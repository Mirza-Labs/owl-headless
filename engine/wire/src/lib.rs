//! Everything of owl-engine that touches the network, behind six C functions.
//!
//! The caller never gets a pointer. A request has a number, and a wrong or old number finds nothing.
//! Memory of the caller is read or written only while a function runs.

mod dial;
mod fetch;
mod watch;

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use fetch::{Job, Part, Wanted};

#[derive(Default)]
struct Jobs {
    last: u64,
    open: HashMap<u64, Arc<Job>>,
}

static JOBS: LazyLock<Mutex<Jobs>> = LazyLock::new(Mutex::default);

/// A lock that a panic left behind is still good: every change under a lock here is a single step.
pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn find(job: u64) -> Option<Arc<Job>> {
    lock(&JOBS).open.get(&job).cloned()
}

/// A panic must not run into Blood. It becomes `otherwise`.
fn guarded<T>(otherwise: T, f: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or(otherwise)
}

/// Bytes of the caller. `None` for a length without a place, or one that no memory can have.
///
/// # Safety
/// `at` must be null or point to `len` bytes that stay readable and unchanged for `'a`.
unsafe fn bytes<'a>(at: *const u8, len: usize) -> Option<&'a [u8]> {
    if len == 0 {
        return Some(&[]);
    }
    if at.is_null() || len > isize::MAX as usize {
        return None;
    }
    // SAFETY: not null and not too long, as just checked; the caller vouches for the rest.
    Some(unsafe { std::slice::from_raw_parts(at, len) })
}

/// Begins a request and returns its number, or 0 when it cannot be sent as it is.
///
/// `head` has a line `Name: value` for each header, ended by a line feed. `first` is how long the headers of the
/// answer may take and `total` how long everything may, both in milliseconds.
///
/// # Safety
/// Each pointer must be null or point to as many readable bytes as the length after it says, until this returns.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn owl_wire_start(
    url: *const u8,
    url_len: usize,
    head: *const u8,
    head_len: usize,
    body: *const u8,
    body_len: usize,
    post: bool,
    refuse_local: bool,
    max_body: u64,
    first: u64,
    total: u64,
) -> u64 {
    guarded(0, || {
        // SAFETY: the caller vouches for these three; they are copied before this function returns.
        let (url, head, body) = unsafe { (bytes(url, url_len), bytes(head, head_len), bytes(body, body_len)) };
        let (Some(url), Some(head), Some(body)) = (url, head, body) else { return 0 };
        let wanted = Wanted {
            url,
            head,
            body: post.then_some(body),
            refuse_local,
            max_body,
            first: Duration::from_millis(first),
            total: Duration::from_millis(total),
        };
        let Some(job) = fetch::start(wanted) else { return 0 };
        let mut jobs = lock(&JOBS);
        jobs.last += 1;
        let number = jobs.last;
        jobs.open.insert(number, job);
        number
    })
}

/// Waits at most `ms` milliseconds. 0: not yet. Above 0: the status of the answer. Below 0: why nothing came,
/// see `Why`. When the time of the request is up, it is stopped here and the answer is `Why::Late`.
#[unsafe(no_mangle)]
pub extern "C" fn owl_wire_wait(job: u64, ms: u64) -> i32 {
    guarded(fetch::Why::Broken as i32, || match find(job) {
        Some(j) => j.wait(Duration::from_millis(ms)),
        None => fetch::Why::Broken as i32,
    })
}

/// Bytes of a part of the answer: 0 the headers as lines, 1 the body, 2 a failure in words.
/// 3 is no part but a yes or no: 1 when the answer came from this computer or the local network.
#[unsafe(no_mangle)]
pub extern "C" fn owl_wire_size(job: u64, part: u32) -> u64 {
    guarded(0, || {
        if part == 3 {
            return find(job).is_some_and(|j| j.is_local()).into();
        }
        let (Some(j), Some(p)) = (find(job), Part::from(part)) else { return 0 };
        j.size(p) as u64
    })
}

/// Copies a part into memory of the caller and forgets it. `len` must be exactly its size, or nothing is copied.
/// Returns the bytes copied.
///
/// # Safety
/// `to` must be null or point to `len` bytes that may be written and that nobody else uses until this returns.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn owl_wire_take(job: u64, part: u32, to: *mut u8, len: usize) -> u64 {
    guarded(0, || {
        let (Some(j), Some(p)) = (find(job), Part::from(part)) else { return 0 };
        if to.is_null() || len == 0 || len != j.size(p) {
            return 0;
        }
        let from = j.take(p);
        if from.len() != len {
            return 0;
        }
        // SAFETY: both have `len` bytes: `from` by the check above, `to` by the word of the caller.
        // `from` is memory of our own, so they cannot overlap.
        unsafe { std::ptr::copy_nonoverlapping(from.as_ptr(), to, len) };
        len as u64
    })
}

/// Forgets a request. One that still runs is stopped and its connection closed.
#[unsafe(no_mangle)]
pub extern "C" fn owl_wire_end(job: u64) {
    guarded((), || {
        let gone = lock(&JOBS).open.remove(&job);
        if let Some(j) = gone {
            j.stop();
        }
    })
}

/// From now on the program ends when it and the one that started it take more than `mb` MB, or when that one is gone.
#[unsafe(no_mangle)]
pub extern "C" fn owl_wire_watch(mb: u64) {
    guarded((), || watch::begin(mb.saturating_mul(1 << 20)))
}

#[cfg(test)]
mod tests;

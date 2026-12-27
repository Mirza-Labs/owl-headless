#!/usr/bin/env python3
"""Starts Chrome and ends it, with everything it started, when it takes too much memory or disk or when the server is gone.

    watch.py LIMIT_MB DISK_MB FREE_MB PROFILE_FOLDER -- chrome arguments ...

It is Chrome's parent and a process of its own, so it also works while the server or a page is busy. It looks about 70 times
a second, with shorter waits above a third of the limit, and counts the footprint, graphics memory included (`ps` does not show it).
The memory of the server and of its engine for simple pages counts too, as pages can make them grow. Once a second it looks at the disk: the profile may take DISK_MB,
and FREE_MB must stay free.
Standard input: the number of the engine's process, one to a line, whenever there is a new one. When it closes, the server is gone; Chrome ends
and its profile folder is deleted.
Standard output: lines of JSON with the memory of each process. Descriptors 3 and 4 belong to Chrome (its debugging pipe).
Exit code 90: too much memory, 91: too much disk. A TERM signal ends Chrome and keeps the profile.
"""
import ctypes, json, os, select, shutil, signal, struct, subprocess, sys, threading, time

MB = 1048576
MAC = sys.platform == "darwin"

if MAC:
    lib = ctypes.CDLL("/usr/lib/libproc.dylib")
    system = ctypes.CDLL("/usr/lib/libSystem.dylib")
    room, pids = ctypes.create_string_buffer(512), (ctypes.c_int * 1024)()

    def look(pid):
        """(memory in bytes, when it started), or None when it is gone."""
        return struct.unpack_from("<QQ", room, 72) if lib.proc_pid_rusage(pid, 2, room) == 0 else None

    def children(parents):
        for p in parents:
            n = lib.proc_listpids(6, p, pids, ctypes.sizeof(pids))  # 6: all processes with this parent
            yield from [c for c in pids[: max(0, n) // 4] if c]

    def free():
        """Percent of the computer's memory that is free."""
        v, n = ctypes.c_int(), ctypes.c_size_t(4)
        return v.value if system.sysctlbyname(b"kern.memorystatus_level", ctypes.byref(v), ctypes.byref(n), None, 0) == 0 else 100
else:
    def fields(pid):
        with open(f"/proc/{pid}/stat") as f:
            return f.read().rsplit(")", 1)[1].split()

    def look(pid):
        """Memory of its own, shared and swapped out. Shared memory counts once for each process, so this is rather too much."""
        try:
            with open(f"/proc/{pid}/status") as f:
                kb = sum(int(l.split()[1]) for l in f if l.startswith(("RssAnon:", "RssShmem:", "VmSwap:")))
            x = fields(pid)
            return None if x[0] == "Z" else (kb * 1024, int(x[19]))
        except (OSError, IndexError):
            return None

    def children(parents):
        parents = set(parents)
        for p in os.listdir("/proc"):
            if p.isdigit():
                try:
                    if int(fields(p)[1]) in parents:
                        yield int(p)
                except (OSError, IndexError):
                    pass

    def free():
        with open("/proc/meminfo") as f:
            v = {l.split(":")[0]: int(l.split()[1]) for l in f}
        return v["MemAvailable"] * 100 // v["MemTotal"]


def tell(what, patient=False):
    """Never waits for the server, which may be busy, except for the last words. A line begins with a line break, as the one before may be cut."""
    line, end = ("\n" + json.dumps(what) + "\n").encode(), time.monotonic() + 1
    while line:
        try:
            line = line[os.write(1, line):]
        except BlockingIOError:
            if not patient or time.monotonic() > end:
                return
            time.sleep(0.01)
        except OSError:
            return


def disk(folder, most, least, found):
    """Looks at the disk for ever, beside the rest: a page can make so many files that it takes long."""
    while not found:
        size = 0
        for at, _, files in os.walk(folder):
            for f in files:
                try:
                    size += os.lstat(os.path.join(at, f)).st_blocks * 512
                except OSError:
                    pass
        if size > most:
            found["wrote"] = size // MB
        # What is free costs nothing to ask, and a page can write a lot in a second.
        for _ in range(5):
            try:
                left = shutil.disk_usage(folder).free
            except OSError:
                left = least
            if left < least and not found:
                found["left"] = left // MB
            time.sleep(0.2)


def tidy(profile):
    """Chrome has a socket in a small folder of its own beside the profile, and leaves it there when it is ended."""
    try:
        folder = os.path.dirname(os.readlink(os.path.join(profile, "SingletonSocket")))
        for f in ("SingletonSocket", "SingletonCookie"):
            if os.path.lexists(os.path.join(folder, f)):
                os.unlink(os.path.join(folder, f))
        os.rmdir(folder)  # only when nothing else is in it
    except OSError:
        pass


class Asked(Exception):
    pass


def asked(*_):
    raise Asked


def main():
    (limit, most, least), profile, command = [int(x) * MB for x in sys.argv[1:4]], sys.argv[4], sys.argv[6:]
    os.set_blocking(1, False)
    signal.signal(signal.SIGTERM, asked)
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # Ctrl-C is for the server, which then ends this too
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    child, known, code, gone, total, full, server, engine, typed = None, {}, 0, False, 0, {}, os.getppid(), 0, b""
    try:
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, pass_fds=(3, 4), start_new_session=True)
        # Only Chrome and the server may hold the pipe: when one ends, the other notices.
        os.close(3)
        os.close(4)
        known[child.pid] = (look(child.pid) or (0, 0))[1]
        tell({"chrome": child.pid})
        threading.Thread(target=disk, args=(profile, most, least, full), daemon=True).start()
        looks, told, searched = 0, time.monotonic(), 0.0
        while child.poll() is None:
            if select.select([0], [], [], 0.003 if total * 3 > limit else 0.012)[0]:
                got = os.read(0, 64)
                if not got:
                    gone = True
                    break
                *whole, typed = (typed + got).split(b"\n")
                engine = int(whole[-1]) if whole else engine
            now = time.monotonic()
            # Nearly all helpers are children of the first process. On Linux a search is slow.
            deep = now - searched > 0.05
            if deep or MAC:
                for c in children(list(known) if deep else [child.pid]):
                    if c not in known and (s := look(c)):
                        known[c] = s[1]
                searched = now if deep else searched
            sizes = {}
            for p, start in list(known.items()):
                s = look(p)
                if s and s[1] == start:
                    sizes[p] = s[0]
                else:
                    del known[p]
            # The server and its engine. Not what else the server has started: with the library that is somebody's own program. When the
            # engine has ended, its number may be that of a stranger.
            if deep and engine and engine not in children([server]):
                engine = 0
            for p in (server, engine) if engine else (server,):
                if s := look(p):
                    sizes[p] = s[0]
            total, looks = sum(sizes.values()), looks + 1
            if total > limit:
                code = 90
                break
            if full:
                code = 91
                break
            if now - told >= 0.25:
                tell({"mb": {p: round(b / MB, 1) for p, b in sizes.items()}, "free": free(), "looks": round(looks / (now - told))})
                looks, told = 0, now
    except Asked:
        pass
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        # First all known ones at once, then whatever they started meanwhile.
        for i in range(100):
            left = [p for p, start in known.items() if (s := look(p)) and s[1] == start]
            for c in list(children(left)):
                if c not in known and (s := look(c)):
                    known[c] = s[1]
                    left.append(c)
            for p in left:
                try:
                    os.kill(p, signal.SIGKILL)
                except OSError:
                    pass
            if code == 90 and i == 0:
                tell({"ended": round(total / MB)}, True)
            if code == 91 and i == 0:
                tell(full, True)
            if child:
                child.poll()
            if not left:
                break
            time.sleep(0.02)
        tidy(profile)
        if gone:
            shutil.rmtree(profile, ignore_errors=True)
    sys.exit(code)


main()

// Types for what the library has, and for nothing else: what is missing is a mistake for the compiler, too.
import type { EventEmitter } from 'node:events';
import type { Readable } from 'node:stream';

type Text = string | RegExp;
type Size = { width: number; height: number };
type Point = { x: number; y: number };
type Box = Point & Size;
type Address = string | RegExp | ((url: URL) => boolean);
type Json = any;
type Timeout = { /** In ms. 0: no limit. */ timeout?: number };
type Until = 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
type Modifier = 'Alt' | 'Control' | 'ControlOrMeta' | 'Meta' | 'Shift';
type Go = Timeout & { waitUntil?: Until };
type Element_ = HTMLElement | SVGElement;

/** What a handle stands for inside the page. */
type Inside<A> = A extends JSHandle<infer T> ? T : A extends object ? { [K in keyof A]: Inside<A[K]> } : A;
type InPage<A, R> = string | ((arg: Inside<A>) => R | Promise<R>);
type OnElement<E, A, R> = string | ((element: E, arg: Inside<A>) => R | Promise<R>);
type HandleOf<T> = T extends Node ? ElementHandle<T> : JSHandle<T>;

type Force = Timeout & { force?: boolean; noWaitAfter?: boolean };
type Press = Force & { position?: Point; trial?: boolean };
type Click = Press & { button?: 'left' | 'right' | 'middle'; clickCount?: number; delay?: number; modifiers?: Modifier[] };
type Hover = Press & { modifiers?: Modifier[] };
type Strict = { /** An error when more than one element fits. */ strict?: boolean };
type Files = string | readonly string[] | UploadFile | readonly UploadFile[];
type UploadFile = { name: string; mimeType: string; buffer: Buffer };
type Choice = { value?: string; label?: string; index?: number };
type Choices = null | string | readonly string[] | Choice | readonly Choice[] | ElementHandle | readonly ElementHandle[];
type State = 'attached' | 'detached' | 'visible' | 'hidden';

type Picture = Timeout & {
  type?: 'png' | 'jpeg'; quality?: number; path?: string; omitBackground?: boolean; animations?: 'disabled' | 'allow'; caret?: 'hide' | 'initial'; scale?: 'css' | 'device';
  mask?: Locator[]; maskColor?: string; style?: string;
};

export type Role = 'alert' | 'alertdialog' | 'application' | 'article' | 'banner' | 'blockquote' | 'button' | 'caption' | 'cell' | 'checkbox' | 'code' | 'columnheader' | 'combobox' | 'complementary' | 'contentinfo' | 'definition' | 'deletion' | 'dialog' | 'directory' | 'document' | 'emphasis' | 'feed' | 'figure' | 'form' | 'generic' | 'grid' | 'gridcell' | 'group' | 'heading' | 'img' | 'insertion' | 'link' | 'list' | 'listbox' | 'listitem' | 'log' | 'main' | 'marquee' | 'math' | 'meter' | 'menu' | 'menubar' | 'menuitem' | 'menuitemcheckbox' | 'menuitemradio' | 'navigation' | 'none' | 'note' | 'option' | 'paragraph' | 'presentation' | 'progressbar' | 'radio' | 'radiogroup' | 'region' | 'row' | 'rowgroup' | 'rowheader' | 'scrollbar' | 'search' | 'searchbox' | 'separator' | 'slider' | 'spinbutton' | 'status' | 'strong' | 'subscript' | 'superscript' | 'switch' | 'tab' | 'table' | 'tablist' | 'tabpanel' | 'term' | 'textbox' | 'time' | 'timer' | 'toolbar' | 'tooltip' | 'tree' | 'treegrid' | 'treeitem';

interface Finders {
  locator(selector: string | Locator, options?: { has?: Locator; hasNot?: Locator; hasText?: Text; hasNotText?: Text }): Locator;
  getByRole(role: Role, options?: { name?: Text; exact?: boolean; checked?: boolean; disabled?: boolean; expanded?: boolean; includeHidden?: boolean; level?: number; pressed?: boolean; selected?: boolean }): Locator;
  getByText(text: Text, options?: { exact?: boolean }): Locator;
  getByLabel(text: Text, options?: { exact?: boolean }): Locator;
  getByPlaceholder(text: Text, options?: { exact?: boolean }): Locator;
  getByAltText(text: Text, options?: { exact?: boolean }): Locator;
  getByTitle(text: Text, options?: { exact?: boolean }): Locator;
  getByTestId(id: Text): Locator;
  frameLocator(selector: string): FrameLocator;
}

/** What is done with one element, once it is found. */
interface Actions {
  click(options?: Click & { steps?: number }): Promise<void>;
  dblclick(options?: Omit<Click, 'clickCount'> & { steps?: number }): Promise<void>;
  tap(options?: Hover): Promise<void>;
  hover(options?: Hover): Promise<void>;
  check(options?: Press): Promise<void>;
  uncheck(options?: Press): Promise<void>;
  setChecked(checked: boolean, options?: Press): Promise<void>;
  fill(value: string, options?: Force): Promise<void>;
  press(key: string, options?: Timeout & { delay?: number; noWaitAfter?: boolean }): Promise<void>;
  type(text: string, options?: Timeout & { delay?: number; noWaitAfter?: boolean }): Promise<void>;
  selectOption(values: Choices, options?: Force): Promise<string[]>;
  setInputFiles(files: Files, options?: Timeout & { noWaitAfter?: boolean }): Promise<void>;
  dispatchEvent(type: string, init?: object, options?: Timeout): Promise<void>;
  focus(options?: Timeout): Promise<void>;
  scrollIntoViewIfNeeded(options?: Timeout): Promise<void>;
  selectText(options?: Timeout & { force?: boolean }): Promise<void>;
  textContent(options?: Timeout): Promise<string | null>;
  innerText(options?: Timeout): Promise<string>;
  innerHTML(options?: Timeout): Promise<string>;
  getAttribute(name: string, options?: Timeout): Promise<string | null>;
  inputValue(options?: Timeout): Promise<string>;
  isEnabled(options?: Timeout): Promise<boolean>;
  isDisabled(options?: Timeout): Promise<boolean>;
  isEditable(options?: Timeout): Promise<boolean>;
  isChecked(options?: Timeout): Promise<boolean>;
  isVisible(options?: Timeout): Promise<boolean>;
  isHidden(options?: Timeout): Promise<boolean>;
  boundingBox(options?: Timeout): Promise<Box | null>;
  screenshot(options?: Picture): Promise<Buffer>;
}

export interface Locator extends Finders, Actions {
  first(): Locator;
  last(): Locator;
  nth(index: number): Locator;
  filter(options?: { has?: Locator; hasNot?: Locator; hasText?: Text; hasNotText?: Text; visible?: boolean }): Locator;
  and(locator: Locator): Locator;
  or(locator: Locator): Locator;
  contentFrame(): FrameLocator;
  page(): Page;
  count(): Promise<number>;
  all(): Promise<Locator[]>;
  allInnerTexts(): Promise<string[]>;
  allTextContents(): Promise<string[]>;
  waitFor(options?: Timeout & { state?: State }): Promise<void>;
  blur(options?: Timeout): Promise<void>;
  clear(options?: Force): Promise<void>;
  pressSequentially(text: string, options?: Timeout & { delay?: number; noWaitAfter?: boolean }): Promise<void>;
  dragTo(target: Locator, options?: Drag): Promise<void>;
  evaluate<R, A = void, E extends Element_ = Element_>(f: OnElement<E, A, R>, arg?: A, options?: Timeout): Promise<R>;
  evaluateHandle<R, A = void, E extends Element_ = Element_>(f: OnElement<E, A, R>, arg?: A, options?: Timeout): Promise<HandleOf<R>>;
  evaluateAll<R, A = void, E extends Element_ = Element_>(f: OnElement<E[], A, R>, arg?: A): Promise<R>;
  elementHandle(options?: Timeout): Promise<ElementHandle<Element_>>;
  elementHandles(): Promise<ElementHandle<Element_>[]>;
}
type Drag = Force & { sourcePosition?: Point; targetPosition?: Point; steps?: number; trial?: boolean };

export interface FrameLocator extends Finders {
  first(): FrameLocator;
  last(): FrameLocator;
  nth(index: number): FrameLocator;
  owner(): Locator;
}

export interface JSHandle<T = any> {
  evaluate<R, A = void>(f: OnElement<T, A, R>, arg?: A): Promise<R>;
  evaluateHandle<R, A = void>(f: OnElement<T, A, R>, arg?: A): Promise<HandleOf<R>>;
  jsonValue(): Promise<T>;
  getProperty(name: string): Promise<JSHandle>;
  getProperties(): Promise<Map<string, JSHandle>>;
  asElement(): T extends Node ? ElementHandle<T> : null;
  dispose(): Promise<void>;
}

export interface ElementHandle<T = Node> extends JSHandle<T>, Actions {
  $(selector: string): Promise<ElementHandle<Element_> | null>;
  $$(selector: string): Promise<ElementHandle<Element_>[]>;
  $eval<R, A = void, E extends Element_ = Element_>(selector: string, f: OnElement<E, A, R>, arg?: A): Promise<R>;
  $$eval<R, A = void, E extends Element_ = Element_>(selector: string, f: OnElement<E[], A, R>, arg?: A): Promise<R>;
  contentFrame(): Promise<Frame | null>;
  ownerFrame(): Promise<Frame | null>;
  waitForSelector(selector: string, options?: Timeout & Strict & { state?: State }): Promise<ElementHandle<Element_> | null>;
  waitForElementState(state: 'visible' | 'hidden' | 'stable' | 'enabled' | 'disabled' | 'editable', options?: Timeout): Promise<void>;
}

/** The functions that a page and a frame share. The ones with a selector use the first element that fits, unless `strict` is given. */
interface Document_ extends Finders {
  evaluate<R, A = void>(f: InPage<A, R>, arg?: A): Promise<R>;
  evaluateHandle<R, A = void>(f: InPage<A, R>, arg?: A): Promise<HandleOf<R>>;
  $(selector: string, options?: Strict): Promise<ElementHandle<Element_> | null>;
  $$(selector: string): Promise<ElementHandle<Element_>[]>;
  $eval<R, A = void, E extends Element_ = Element_>(selector: string, f: OnElement<E, A, R>, arg?: A, options?: Strict): Promise<R>;
  $$eval<R, A = void, E extends Element_ = Element_>(selector: string, f: OnElement<E[], A, R>, arg?: A): Promise<R>;
  goto(url: string, options?: Go & { referer?: string }): Promise<Response | null>;
  setContent(html: string, options?: Go): Promise<void>;
  content(): Promise<string>;
  title(): Promise<string>;
  url(): string;
  waitForLoadState(state?: Until, options?: Timeout): Promise<void>;
  waitForURL(url: Address, options?: Go): Promise<void>;
  /** @deprecated */ waitForNavigation(options?: Go & { url?: Address }): Promise<Response | null>;
  waitForFunction<R, A = void>(f: InPage<A, R>, arg?: A, options?: Timeout & { polling?: number | 'raf' }): Promise<HandleOf<R>>;
  waitForSelector(selector: string, options?: Timeout & Strict & { state?: 'attached' | 'visible' }): Promise<ElementHandle<Element_>>;
  waitForSelector(selector: string, options: Timeout & Strict & { state?: State }): Promise<ElementHandle<Element_> | null>;
  waitForTimeout(ms: number): Promise<void>;
  addScriptTag(options: { url?: string; path?: string; content?: string; type?: string }): Promise<ElementHandle>;
  addStyleTag(options: { url?: string; path?: string; content?: string }): Promise<ElementHandle>;
  dragAndDrop(source: string, target: string, options?: Drag & Strict): Promise<void>;
  click(selector: string, options?: Click & Strict): Promise<void>;
  dblclick(selector: string, options?: Omit<Click, 'clickCount'> & Strict): Promise<void>;
  tap(selector: string, options?: Hover & Strict): Promise<void>;
  hover(selector: string, options?: Hover & Strict): Promise<void>;
  check(selector: string, options?: Press & Strict): Promise<void>;
  uncheck(selector: string, options?: Press & Strict): Promise<void>;
  setChecked(selector: string, checked: boolean, options?: Press & Strict): Promise<void>;
  fill(selector: string, value: string, options?: Force & Strict): Promise<void>;
  press(selector: string, key: string, options?: Timeout & Strict & { delay?: number; noWaitAfter?: boolean }): Promise<void>;
  type(selector: string, text: string, options?: Timeout & Strict & { delay?: number; noWaitAfter?: boolean }): Promise<void>;
  selectOption(selector: string, values: Choices, options?: Force & Strict): Promise<string[]>;
  setInputFiles(selector: string, files: Files, options?: Timeout & Strict & { noWaitAfter?: boolean }): Promise<void>;
  dispatchEvent(selector: string, type: string, init?: object, options?: Timeout & Strict): Promise<void>;
  focus(selector: string, options?: Timeout & Strict): Promise<void>;
  textContent(selector: string, options?: Timeout & Strict): Promise<string | null>;
  innerText(selector: string, options?: Timeout & Strict): Promise<string>;
  innerHTML(selector: string, options?: Timeout & Strict): Promise<string>;
  getAttribute(selector: string, name: string, options?: Timeout & Strict): Promise<string | null>;
  inputValue(selector: string, options?: Timeout & Strict): Promise<string>;
  isEnabled(selector: string, options?: Timeout & Strict): Promise<boolean>;
  isDisabled(selector: string, options?: Timeout & Strict): Promise<boolean>;
  isEditable(selector: string, options?: Timeout & Strict): Promise<boolean>;
  isChecked(selector: string, options?: Timeout & Strict): Promise<boolean>;
  isVisible(selector: string, options?: Timeout & Strict): Promise<boolean>;
  isHidden(selector: string, options?: Timeout & Strict): Promise<boolean>;
}

export interface Frame extends Document_ {
  name(): string;
  page(): Page;
  parentFrame(): Frame | null;
  childFrames(): Frame[];
  isDetached(): boolean;
  frameElement(): Promise<ElementHandle>;
}

type PageEvents = {
  close: Page; crash: Page; load: Page; domcontentloaded: Page; popup: Page;
  console: ConsoleMessage; dialog: Dialog; download: Download; filechooser: FileChooser; pageerror: Error;
  frameattached: Frame; framedetached: Frame; framenavigated: Frame;
  request: Request; requestfinished: Request; requestfailed: Request; response: Response;
};
type ContextEvents = {
  close: BrowserContext; page: Page; pageclose: Page; pageload: Page; download: Download; frameattached: Frame; framedetached: Frame; framenavigated: Frame; console: ConsoleMessage; dialog: Dialog; weberror: { page(): Page; error(): Error };
  request: Request; requestfinished: Request; requestfailed: Request; response: Response;
};
interface Events<E> {
  on<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  once<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  addListener<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  prependListener<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  off<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  removeListener<K extends keyof E>(event: K, listener: (value: E[K]) => any): this;
  removeAllListeners(event?: keyof E): this;
}
interface Waiting<E> {
  waitForEvent<K extends keyof E>(event: K, options?: (Timeout & { predicate?: (value: E[K]) => boolean | Promise<boolean> }) | ((value: E[K]) => boolean | Promise<boolean>)): Promise<E[K]>;
}

/** What pages and contexts have in common. */
interface Settings {
  setDefaultTimeout(ms: number): void;
  setDefaultNavigationTimeout(ms: number): void;
  setExtraHTTPHeaders(headers: Record<string, string>): Promise<void>;
  addInitScript<A = void>(script: string | { path?: string; content?: string } | ((arg: A) => any), arg?: A): Promise<void>;
  exposeFunction(name: string, f: (...args: any[]) => any): Promise<void>;
  exposeBinding(name: string, f: (source: { page: Page; context: BrowserContext; frame: Frame }, ...args: any[]) => any): Promise<void>;
  route(url: Address, handler: (route: Route, request: Request) => any, options?: { times?: number }): Promise<void>;
  unroute(url: Address, handler?: (route: Route, request: Request) => any): Promise<void>;
  unrouteAll(): Promise<void>;
  readonly request: APIRequestContext;
}

export interface Page extends Document_, Settings, Events<PageEvents>, Waiting<PageEvents> {
  readonly keyboard: Keyboard;
  readonly mouse: Mouse;
  readonly touchscreen: Touchscreen;
  context(): BrowserContext;
  mainFrame(): Frame;
  frames(): Frame[];
  frame(which: string | { name?: string; url?: Address }): Frame | null;
  opener(): Promise<Page | null>;
  close(options?: { runBeforeUnload?: boolean }): Promise<void>;
  isClosed(): boolean;
  reload(options?: Go): Promise<Response | null>;
  goBack(options?: Go): Promise<Response | null>;
  goForward(options?: Go): Promise<Response | null>;
  bringToFront(): Promise<void>;
  viewportSize(): Size | null;
  setViewportSize(size: Size): Promise<void>;
  emulateMedia(options?: { media?: 'screen' | 'print' | null; colorScheme?: 'light' | 'dark' | 'no-preference' | null; reducedMotion?: 'reduce' | 'no-preference' | null; forcedColors?: 'active' | 'none' | null; contrast?: 'more' | 'no-preference' | null }): Promise<void>;
  screenshot(options?: Picture & { fullPage?: boolean; clip?: Box }): Promise<Buffer>;
  pdf(options?: {
    path?: string; format?: string; width?: string | number; height?: string | number; landscape?: boolean; scale?: number; pageRanges?: string; preferCSSPageSize?: boolean; printBackground?: boolean;
    margin?: { top?: string | number; right?: string | number; bottom?: string | number; left?: string | number }; displayHeaderFooter?: boolean; headerTemplate?: string; footerTemplate?: string; tagged?: boolean; outline?: boolean;
  }): Promise<Buffer>;
  waitForRequest(what: string | RegExp | ((request: Request) => boolean | Promise<boolean>), options?: Timeout): Promise<Request>;
  waitForResponse(what: string | RegExp | ((response: Response) => boolean | Promise<boolean>), options?: Timeout): Promise<Response>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface Keyboard {
  down(key: string): Promise<void>;
  up(key: string): Promise<void>;
  press(key: string, options?: { delay?: number }): Promise<void>;
  type(text: string, options?: { delay?: number }): Promise<void>;
  insertText(text: string): Promise<void>;
}
export interface Mouse {
  move(x: number, y: number, options?: { steps?: number }): Promise<void>;
  down(options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number }): Promise<void>;
  up(options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number }): Promise<void>;
  click(x: number, y: number, options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number; delay?: number }): Promise<void>;
  dblclick(x: number, y: number, options?: { button?: 'left' | 'right' | 'middle'; delay?: number }): Promise<void>;
  wheel(deltaX: number, deltaY: number): Promise<void>;
}
export interface Touchscreen { tap(x: number, y: number): Promise<void> }

type Header = { name: string; value: string };
export interface Request {
  url(): string;
  method(): string;
  resourceType(): string;
  headers(): Record<string, string>;
  allHeaders(): Promise<Record<string, string>>;
  headersArray(): Promise<Header[]>;
  headerValue(name: string): Promise<string | null>;
  postData(): string | null;
  postDataBuffer(): Buffer | null;
  postDataJSON(): Json;
  isNavigationRequest(): boolean;
  frame(): Frame;
  redirectedFrom(): Request | null;
  redirectedTo(): Request | null;
  failure(): { errorText: string } | null;
  response(): Promise<Response | null>;
}
export interface Response {
  url(): string;
  status(): number;
  statusText(): string;
  ok(): boolean;
  headers(): Record<string, string>;
  allHeaders(): Promise<Record<string, string>>;
  headersArray(): Promise<Header[]>;
  headerValue(name: string): Promise<string | null>;
  headerValues(name: string): Promise<string[]>;
  request(): Request;
  frame(): Frame;
  fromServiceWorker(): boolean;
  finished(): Promise<Error | null>;
  body(): Promise<Buffer>;
  text(): Promise<string>;
  json(): Promise<Json>;
}
type Change = { url?: string; method?: string; headers?: Record<string, string>; postData?: string | Buffer | object };
export interface Route {
  request(): Request;
  abort(code?: 'aborted' | 'accessdenied' | 'addressunreachable' | 'blockedbyclient' | 'blockedbyresponse' | 'connectionaborted' | 'connectionclosed' | 'connectionfailed' | 'connectionrefused' | 'connectionreset' | 'internetdisconnected' | 'namenotresolved' | 'timedout' | 'failed'): Promise<void>;
  fulfill(options?: { status?: number; headers?: Record<string, string>; contentType?: string; body?: string | Buffer; json?: Json; path?: string; response?: APIResponse }): Promise<void>;
  continue(options?: Change): Promise<void>;
  fallback(options?: Change): Promise<void>;
  fetch(options?: Change & Timeout & { maxRedirects?: number }): Promise<APIResponse>;
}

type Ask = Timeout & { params?: Record<string, string | number | boolean> | URLSearchParams | string; headers?: Record<string, string>; data?: string | Buffer | object; form?: Record<string, string | number | boolean>; maxRedirects?: number; failOnStatusCode?: boolean };
export interface APIRequestContext {
  get(url: string, options?: Ask): Promise<APIResponse>;
  post(url: string, options?: Ask): Promise<APIResponse>;
  put(url: string, options?: Ask): Promise<APIResponse>;
  patch(url: string, options?: Ask): Promise<APIResponse>;
  delete(url: string, options?: Ask): Promise<APIResponse>;
  head(url: string, options?: Ask): Promise<APIResponse>;
  fetch(urlOrRequest: string | Request, options?: Ask & { method?: string }): Promise<APIResponse>;
}
export interface APIResponse {
  url(): string;
  status(): number;
  statusText(): string;
  ok(): boolean;
  headers(): Record<string, string>;
  headersArray(): Header[];
  body(): Promise<Buffer>;
  text(): Promise<string>;
  json(): Promise<Json>;
  dispose(): Promise<void>;
}

export interface ConsoleMessage { type(): string; text(): string; args(): JSHandle[]; location(): { url: string; line: number; column: number; lineNumber: number; columnNumber: number }; page(): Page }
export interface Dialog { type(): 'alert' | 'confirm' | 'prompt' | 'beforeunload'; message(): string; defaultValue(): string; page(): Page; accept(text?: string): Promise<void>; dismiss(): Promise<void> }
export interface FileChooser { page(): Page; element(): ElementHandle; isMultiple(): boolean; setFiles(files: Files, options?: Timeout): Promise<void> }
export interface Download {
  url(): string; suggestedFilename(): string; page(): Page; path(): Promise<string>; saveAs(path: string): Promise<void>; createReadStream(): Promise<Readable>; failure(): Promise<string | null>; delete(): Promise<void>; cancel(): Promise<void>;
}
export interface CDPSession extends EventEmitter { send(method: string, params?: object): Promise<any>; detach(): Promise<void> }

export interface Cookie { name: string; value: string; domain: string; path: string; /** Seconds since 1970, or -1 for a cookie that ends with the browser. */ expires: number; httpOnly: boolean; secure: boolean; sameSite: 'Strict' | 'Lax' | 'None' }
type NewCookie = { name: string; value: string; url?: string } & Partial<Omit<Cookie, 'name' | 'value'>>;
export interface StorageState { cookies: Cookie[]; origins: { origin: string; localStorage: { name: string; value: string }[] }[] }
type Place = { latitude: number; longitude: number; accuracy?: number };

export interface ContextOptions {
  acceptDownloads?: boolean;
  baseURL?: string;
  bypassCSP?: boolean;
  colorScheme?: 'light' | 'dark' | 'no-preference' | 'no-override' | null;
  contrast?: 'more' | 'no-preference' | 'no-override' | null;
  deviceScaleFactor?: number;
  extraHTTPHeaders?: Record<string, string>;
  forcedColors?: 'active' | 'none' | 'no-override' | null;
  geolocation?: Place;
  hasTouch?: boolean;
  httpCredentials?: { username: string; password: string; origin?: string };
  isMobile?: boolean;
  javaScriptEnabled?: boolean;
  locale?: string;
  offline?: boolean;
  permissions?: string[];
  reducedMotion?: 'reduce' | 'no-preference' | 'no-override' | null;
  screen?: Size;
  serviceWorkers?: 'allow' | 'block';
  storageState?: string | StorageState | null;
  timezoneId?: string;
  userAgent?: string;
  /** Null: the size of the window. */
  viewport?: Size | null;
}

export interface BrowserContext extends Settings, Events<ContextEvents>, Waiting<ContextEvents> {
  browser(): Browser;
  pages(): Page[];
  newPage(): Promise<Page>;
  close(): Promise<void>;
  isClosed(): boolean;
  cookies(urls?: string | readonly string[]): Promise<Cookie[]>;
  addCookies(cookies: readonly NewCookie[]): Promise<void>;
  clearCookies(options?: { name?: Text; domain?: Text; path?: Text }): Promise<void>;
  storageState(options?: { path?: string }): Promise<StorageState>;
  grantPermissions(permissions: readonly string[], options?: { origin?: string }): Promise<void>;
  clearPermissions(): Promise<void>;
  setGeolocation(place: Place | null): Promise<void>;
  setOffline(offline: boolean): Promise<void>;
  newCDPSession(page: Page | Frame): Promise<CDPSession>;
  [Symbol.asyncDispose](): Promise<void>;
}

type BrowserEvents = { disconnected: Browser; context: BrowserContext };
export interface Browser extends Events<BrowserEvents> {
  browserType(): BrowserType;
  version(): string;
  isConnected(): boolean;
  contexts(): BrowserContext[];
  newContext(options?: ContextOptions): Promise<BrowserContext>;
  newPage(options?: ContextOptions): Promise<Page>;
  newBrowserCDPSession(): Promise<CDPSession>;
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface LaunchOptions extends Timeout {
  executablePath?: string;
  channel?: 'chrome' | 'chromium' | 'chromium-headless-shell';
  headless?: true;
  args?: string[];
  chromiumSandbox?: boolean;
  handleSIGINT?: boolean;
  handleSIGTERM?: boolean;
  handleSIGHUP?: boolean;
  /** Only here: Chrome is ended when it and the script take more than this, in MB. 3000 if not given, or $OWL_MAX_MEMORY. */
  maxMemory?: number;
  /** Only here: Chrome is ended when its pages have stored more than this, in MB. 2000 if not given. */
  maxDisk?: number;
}
export interface BrowserType { name(): 'chromium'; executablePath(): string; launch(options?: LaunchOptions): Promise<Browser> }

export const chromium: BrowserType;
export type DeviceName = 'Desktop Chrome' | 'Pixel 7';
export const devices: Record<DeviceName, { userAgent: string; screen: Size; viewport: Size; deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean; defaultBrowserType: 'chromium' }>;
declare class TimeoutError extends Error {}
export const errors: { TimeoutError: typeof TimeoutError };
export const selectors: { setTestIdAttribute(name: string): void };
declare const all: { chromium: typeof chromium; devices: typeof devices; errors: typeof errors; selectors: typeof selectors };
export default all;
export {};

import {
  ClerkProvider,
  SignIn,
  SignUp,
  SignOutButton,
  UserButton,
  useAuth,
  useUser,
} from "@clerk/react";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Pause,
  Play,
  Layers3,
  AudioLines,
  Clapperboard,
  LogOut,
  Eye,
  EyeOff,
} from "lucide-react";
import Studio from "./studio";
import { selectOwner } from "./device/scope";
import "./public.css";

type User = { id: string; name: string };
async function call(action: string, body?: object) {
  const res = await fetch(
    "/api/" + action,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Try again shortly.");
  return data;
}
async function request(action: string, body?: object) {
  return (await call(action, body)).user as User | null;
}
function changed(url: string) {
  localStorage.setItem("account-change", crypto.randomUUID());
  location.replace(url);
}
const key = document.querySelector<HTMLMetaElement>(
  'meta[name="clerk-key"]',
)?.content;
export function PublicSite() {
  if (!key) return <LocalSite />;
  return (
    <ClerkProvider
      publishableKey={key}
      signInUrl="/login"
      signUpUrl="/signup"
      afterSignOutUrl="/"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
      appearance={{
        variables: { colorPrimary: "#7241cd", borderRadius: "12px" },
      }}
    >
      <ClerkSite />
    </ClerkProvider>
  );
}
function ClerkSite() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const { user } = useUser();
  const [owner, setOwner] = useState("");
  const [error, fail] = useState(false);
  const path = location.pathname;
  const publicRoute = ["/", "/login", "/signup"].includes(path);
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      if (!publicRoute || owner) location.replace("/login");
      return;
    }
    if (publicRoute) {
      location.replace("/dashboard");
      return;
    }
    if (owner) {
      if (owner !== userId) location.replace("/dashboard");
      return;
    }
    const expected = userId;
    let live = true;
    async function check() {
      try {
        const token = await getToken();
        const r = await fetch("/api/session", {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!live) return;
        if (!expected || data.user.subject !== expected) throw Error();
        selectOwner(data.user.id);
        setOwner(expected);
        fail(false);
      } catch {
        if (live) fail(true);
      }
    }
    check();
    return () => {
      live = false;
    };
  }, [isLoaded, isSignedIn, userId, owner, path, publicRoute, getToken]);
  useEffect(() => {
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  if (!isLoaded || !isSignedIn) {
    if (publicRoute) return <Marketing clerk />;
    return <div className="gate">Opening your studio…</div>;
  }
  if (error)
    return (
      <div className="gate">
        Session verification failed.{" "}
        <button onClick={() => location.reload()}>Retry</button>
        <SignOutButton />
      </div>
    );
  if (owner !== userId) return <div className="gate">Opening your studio…</div>;
  return (
    <Studio
      path={path}
      account={
        <div className="identity">
          <UserButton />
          <span>
            {user?.fullName ||
              user?.username ||
              user?.primaryEmailAddress?.emailAddress ||
              "Creator"}
          </span>
          <SignOutButton>
            <button aria-label="Sign out" title="Sign out">
              <LogOut />
            </button>
          </SignOutButton>
        </div>
      }
    />
  );
}
function LocalSite() {
  const [user, set] = useState<User | null>();
  const [error, fail] = useState(false);
  const path = location.pathname;
  useEffect(() => {
    let current: string | undefined,
      live = true;
    const check = async () => {
      try {
        const next = await request("session");
        if (!live) return;
        const id = next?.id || "";
        if (current !== undefined) {
          if (id !== current) location.replace("/");
          return;
        }
        current = id;
        if (next) {
          if (["/login", "/signup"].includes(path))
            return location.replace("/dashboard");
          selectOwner(id);
        } else if (!["/", "/signup", "/login"].includes(path))
          return location.replace("/login");
        set(next);
      } catch {
        if (live && current === undefined) fail(true);
      }
    };
    const storage = (e: StorageEvent) => {
      if (e.key === "account-change") location.replace("/");
    };
    check();
    const interval = setInterval(check, 60000);
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      clearInterval(interval);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
    };
  }, [path]);
  if (error)
    return (
      <div className="gate">
        Couldn’t reach the account server. <a href="/">Retry</a>
      </div>
    );
  if (user === undefined) return <div className="gate">Opening Storynova…</div>;
  if (user)
    return (
      <Studio
        path={path}
        account={
          <div className="identity">
            <b>{user.name[0].toUpperCase()}</b>
            <span>{user.name}</span>
            <button
              title="Sign out"
              aria-label="Sign out"
              onClick={async () => {
                await request("logout", {});
                changed("/");
              }}
            >
              <LogOut />
            </button>
          </div>
        }
      />
    );
  return <Marketing clerk={false} />;
}
function Marketing({ clerk }: { clerk: boolean }) {
  const path = location.pathname;
  const home = path === "/";
  return (
    <div className="showcase">
      <div className="shell">
        <div className="mast">
          <a className="wordmark" href="/">
            <img src="/studio.svg" width="34" height="34" alt="" />
            STORYNOVA
          </a>
          {home && (
            <a className="tour" href="#workflow">
              How it works
            </a>
          )}
          {path !== "/login" && (
            <a className="signin" href="/login">
              Sign in
            </a>
          )}
          {path !== "/signup" && (
            <a className="pill" href="/signup">
              Get started <ArrowRight />
            </a>
          )}
        </div>
        <div className="intro">
          {home ? (
            <div className="pitch">
              <div className="eyeline">
                <span />
                Manga video studio
              </div>
              <h1>
                Turn panels
                <br />
                into <em>motion.</em>
              </h1>
              <p>
                Build videos from manga, manhwa and comics. Sync your voice,
                frame each shot and add subtitles in your browser.
              </p>
              <a className="pill big" href="/signup">
                Start creating <ArrowRight />
              </a>
            </div>
          ) : clerk ? (
            <div className="clerkAccess">
              {path === "/signup" ? (
                <SignUp routing="hash" signInUrl="/login" />
              ) : (
                <SignIn routing="hash" signUpUrl="/signup" />
              )}
              <p>Projects stay in this browser on this device.</p>
            </div>
          ) : (
            <Login signup={path === "/signup"} />
          )}
          <Preview />
        </div>
        {home && (
          <section id="workflow">
            <h2>From page to playback</h2>
            <div className="steps">
              {(
                [
                  [
                    Layers3,
                    "Import your art",
                    "Drop in images, a PDF or a comic archive. Adjust the detected panels and reading order.",
                  ],
                  [
                    AudioLines,
                    "Time your story",
                    "Pair your script with a recording. Fine-tune narration, captions and camera moves for each panel.",
                  ],
                  [
                    Clapperboard,
                    "Export on your device",
                    "Preview the edit and save an MP4 or WebM using a compatible browser. Your artwork stays on your device.",
                  ],
                ] as const
              ).map(([Icon, title, copy]) => (
                <div key={title}>
                  <Icon />
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="foot">
          © {new Date().getFullYear()} Storynova{" "}
          <a href="/THIRD-PARTY-NOTICES.txt">Open-source notices</a>
        </div>
      </div>
    </div>
  );
}
function Login({ signup }: { signup: boolean }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [visible, show] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    wait(true);
    fail("");
    try {
      await request(signup ? "signup" : "login", Object.fromEntries(form));
      changed("/dashboard");
    } catch (err) {
      fail(err instanceof Error ? err.message : "Unable to connect.");
      wait(false);
    }
  }
  return (
    <div className="access">
      <h1>{signup ? "Create your account" : "Welcome back"}</h1>
      <p>
        Projects stay in this browser. Use the same device and browser profile
        to reopen your work.
      </p>
      <small>
        Local account mode · Set CLERK_PUBLISHABLE_KEY to enable Clerk.
      </small>
      <form onSubmit={submit}>
        <label>
          Username
          <input
            name="name"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            pattern="[a-zA-Z0-9_\-]{3,32}"
            title="3–32 letters, numbers, underscores or hyphens"
          />
        </label>
        {signup && <small>3–32 letters, numbers, underscores or hyphens</small>}
        <label htmlFor="pass">Password</label>
        <div className="secret">
          <input
            id="pass"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete={signup ? "new-password" : "current-password"}
            required
            minLength={12}
            maxLength={128}
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        {signup && (
          <small>12–128 characters. Save it in your password manager.</small>
        )}
        {error && <div role="alert">{error}</div>}
        <button className="pill big" disabled={busy}>
          {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}{" "}
          <ArrowRight />
        </button>
        <div>
          {signup ? "Already have an account?" : "New to Storynova?"}{" "}
          <a href={signup ? "/login" : "/signup"}>
            {signup ? "Sign in" : "Create account"}
          </a>
        </div>
      </form>
    </div>
  );
}
function Preview() {
  const [time, seek] = useState(0),
    [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - time * 1000;
    let frame = 0;
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      seek(Math.min(8, t));
      if (t >= 8) play(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return (
    <div className="player">
      <div className="art">
        <Landscape time={time} />
      </div>
      <div className="transport">
        <button
          aria-label={playing ? "Pause preview" : "Play preview"}
          onClick={() => {
            if (time >= 8) seek(0);
            play(!playing);
          }}
        >
          {playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <output>0:0{Math.floor(time)}</output>
        <input
          aria-label="Preview position"
          type="range"
          min="0"
          max="8"
          step=".01"
          value={time}
          onChange={(e) => {
            play(false);
            seek(+e.target.value);
          }}
        />
        <output>0:08</output>
      </div>
    </div>
  );
}
function Landscape({ time: t }: { time: number }) {
  const trees = (count: number, y: number) =>
    Array.from({ length: count }, (_, i) => (
      <use
        key={i}
        href="#fir"
        transform={`translate(${(i * 830) / count - 10} ${y + 34 * Math.sin((i * 9) / count)}) scale(${0.18 + 0.6 * Math.abs(Math.sin(i * 123))})`}
      />
    ));
  return (
    <svg
      className="land"
      viewBox="0 0 800 540"
      role="img"
      aria-label="A crimson gate above a pine forest at sunset"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#4531a1" />
          <stop offset=".34" stopColor="#db78ad" />
          <stop offset=".64" stopColor="#ffab74" />
          <stop offset="1" stopColor="#ffdf9c" />
        </linearGradient>
        <pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".95" fill="#331559" />
        </pattern>
        <path
          id="fir"
          d="M0 0l-2-16-22 2 14-10-10 2 13-14-12 4 14-18-10 3 11-17-6 2L0-96 8-65 5-67 13-50 6-52 19-35 9-38 19-25 10-26 23-14 2-16 2 0Z"
        />
      </defs>
      <rect width="800" height="540" fill="url(#sky)" />
      <circle cx="512" cy={240 - t * 4} r="142" fill="#fff2bc" />
      <g fill="#ffd4ba" opacity=".66" transform={`translate(${-t * 6} 0)`}>
        <path d="M0 152l228-12-66 12 264 7-263 7 93 8H0M920 198l-273-13 27 9-184 7 202 2-63 7 291 7M0 95l340-16-75 12 125 4Z" />
      </g>
      <path
        d="M0 340L80 251 142 281 207 228 267 258 336 185 374 224 394 227 465 293 511 270 550 289 675 222 800 243V530H0"
        fill="#aa639b"
      />
      <path
        fill="#ffd0b2"
        d="M336 185l38 39 20 3 71 66-93-51 27 39-61-67 7 23-15-16-44 27Z"
      />
      <path
        fill="#694582"
        d="M0 189L119 286 159 274 246 325 308 308 422 360 594 294 637 274 692 286 800 201V540H0Z"
      />
      <path d="M0 206L355 364 800 238V510H0Z" fill="url(#dots)" />
      <g fill="#49316d">{trees(105, 408)}</g>
      <path d="M0 370Q200 351 340 407T800 350V540H0" fill="#49316d" />
      <path d="M0 435Q210 378 470 416L130 439 640 423 0 504" fill="#b479af" />
      <g
        transform={`translate(400 270) scale(${1 + t * 0.022}) translate(-400 -270)`}
      >
        <g fill="#211937">
          {trees(70, 502)}
          <path d="M0 488L800 434V540H0Z" />
        </g>
        <g transform="translate(290 125) rotate(-3 210 210)">
          <path
            fill="#39152d"
            d="M40 53H380V77H40ZM-2 112H420V130H-2ZM193 62H222V120H193Z"
          />
          <path
            stroke="#491332"
            strokeWidth="38"
            d="M96 60L76 358M322 60L342 358"
          />
          <path
            stroke="#e33939"
            strokeWidth="24"
            d="M90 60L70 358M316 60L336 358"
          />
          <path
            stroke="#ff8851"
            strokeWidth="4"
            d="M80 72L60 358M306 72L326 358"
          />
          <path
            fill="#ec423b"
            d="M-4 109H414V122H-4ZM-12 23Q184 70 429 23L397 61Q190 86 14 59Z"
          />
          <path
            fill="#170f28"
            d="M-31 0Q195 58 450 0L431 29Q240 76-14 29ZM49 294H101V366H49ZM314 294H368V366H314Z"
          />
          <path
            d="M94 141Q198 206 320 141"
            stroke="#30162c"
            strokeWidth="4"
            fill="none"
          />
          {[135, 180, 225, 270].map((x, i) => (
            <path
              key={x}
              transform={`translate(${x} ${i === 0 || i === 3 ? 161 : 172})`}
              d="M0 0h9l-4 11h5l-11 20 2-13h-6Z"
              fill="#fff0b7"
            />
          ))}
        </g>
        <g fill="#100d22">
          <path d="M0 427L200 491 309 479 357 463 560 451 640 432 800 417V540H0Z" />
          <use href="#fir" transform="translate(51 520) scale(4.9)" />
          <use href="#fir" transform="translate(145 506) scale(3.1)" />
          <use href="#fir" transform="translate(775 510) scale(3.5)" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path
              key={i}
              d={`M${445 - i * 18} ${461 + i * 14}h${90 + i * 18}l-7 4H${438 - i * 18}Z`}
              fill="#855481"
            />
          ))}
        </g>
      </g>
      <g fill="#261538" transform={`translate(${-t * 11} ${-t * 3})`}>
        {[
          [292, 128],
          [342, 110],
          [375, 141],
          [432, 89],
          [389, 99],
        ].map(([x, y]) => (
          <path
            key={x}
            transform={`translate(${x} ${y}) rotate(${(x % 30) - 18})`}
            d="M-17-7Q-5-5 0 0Q6-8 18-6Q4-3 0 6Z"
          />
        ))}
      </g>
      {Array.from({ length: 34 }, (_, i) => (
        <ellipse
          key={i}
          transform={`translate(${(i * 137 + t * 40) % 800} ${(i * 73 + t * 23) % 540}) rotate(${i * 59 + t * 70})`}
          rx={(i % 5) + 2}
          ry="2"
          fill="#ff998d"
        />
      ))}
    </svg>
  );
}

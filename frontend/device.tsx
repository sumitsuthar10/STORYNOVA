import { createRoot } from "react-dom/client";
import "@fontsource-variable/outfit";
import "@fontsource/noto-sans-devanagari/400.css";
import "./app/globals.css";
import Studio from "./components/studio";
const root = createRoot(document.getElementById("root")!);
if (process.env.NEXT_PUBLIC_ACCOUNTS === "1") {
  import("./components/public").then(({ PublicSite }) =>
    root.render(<PublicSite />),
  );
} else root.render(<Studio path={location.pathname} />);

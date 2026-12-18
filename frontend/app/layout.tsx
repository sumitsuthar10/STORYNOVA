import "@fontsource-variable/outfit";
import "@fontsource/noto-sans-devanagari/400.css";
import "./globals.css";
export const metadata = {
  icons: { icon: "/studio.svg" },
  title: "STORYNOVA · Manga Studio",
  description: "Edit narrated manga and manhwa videos on your computer.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

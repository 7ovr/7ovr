import { Html } from "../../html";
export const viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#151515" },
  ],
};
export const metadata = {
  referrer: "no-referrer",
  title: "CMS",
  robots: { index: false, follow: false },
};
export default function AdminLayout({ children }) {
  return <Html lang="en">{children}</Html>;
}

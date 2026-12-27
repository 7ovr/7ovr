import { Html } from "../../../html";

export default async function Layout({ children, params }) {
  const { locale = [] } = await params;
  return <Html lang={locale[0] === "en" ? "en" : "pl"}>{children}</Html>;
}

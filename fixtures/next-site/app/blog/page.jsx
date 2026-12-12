import { editor as cms } from "../../editor";

export const dynamic = "force-static";
export default async function Blog() {
  const [paths, home, href] = await Promise.all([
    cms.paths("posts"),
    cms.readPage("home", "pl"),
    cms.pathFor("home", "pl"),
  ]);
  const articles = await Promise.all(paths.map((path) => cms.read(path, "posts", "article")));
  return (
    <>
      {home && href && <a href={href}>{home.title}</a>}
      <ul>
        {articles.map(({ pathname, content, locale }) => (
          <li key={pathname}>
            <a href={pathname} lang={locale}>
              {content.title}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

import { editor as cms } from "./editor";

export async function Document({ page }) {
  const { content, model } = page;
  const heading = <h1>{content.title}</h1>;
  if (model === "home") return <main>{heading}</main>;
  const [image] = content.cover ? await cms.media([content.cover.id]) : [];
  return (
    <article>
      {heading}
      <p>{content.body}</p>
      <p>{content.credit}</p>
      {image && (
        <img
          src={image.url}
          srcSet={image.srcSet}
          sizes="100vw"
          style={{ maxWidth: "100%", height: "auto" }}
          loading="lazy"
          decoding="async"
          alt={content.cover.decorative ? "" : content.cover.alt}
          width={image.width}
          height={image.height}
        />
      )}
    </article>
  );
}

import { editor as cms } from "./editor";

export async function Document({ page, editing = false }) {
  const { content, model } = page;
  const heading = <h1 data-7ovr-field={editing ? "title" : undefined}>{content.title}</h1>;
  if (model === "home") return <main>{heading}</main>;
  const [image] = content.cover ? await cms.media([content.cover.id]) : [];
  return (
    <article>
      {heading}
      <p data-7ovr-field={editing ? "body" : undefined}>{content.body}</p>
      <p data-7ovr-field={editing ? "credit" : undefined}>{content.credit}</p>
      {image && (
        <img
          data-7ovr-field={editing ? "cover" : undefined}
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

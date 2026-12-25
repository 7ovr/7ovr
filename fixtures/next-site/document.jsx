import { editor as cms } from "./editor";

export async function Document({ page, editing = false }) {
  const { content, model } = page;
  const mark = (name) => {
    const value = content[name];
    return editing && (typeof value === "string" ? value.trim() : value)
      ? { "data-7ovr-field": name }
      : {};
  };
  const heading = <h1 {...mark("title")}>{content.title}</h1>;
  if (model === "home") return <main>{heading}</main>;
  const [image] = content.cover ? await cms.media([content.cover.id]) : [];
  return (
    <article>
      {heading}
      <p {...mark("body")}>{content.body}</p>
      <p {...mark("credit")}>{content.credit}</p>
      {image && (
        <img
          {...mark("cover")}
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

export default async function Contact({ searchParams }) {
  if ((await searchParams).sent) return <h1>Thanks</h1>;
  return (
    <form method="post" action="/api/contact">
      <label>
        Email
        <input type="email" name="email" required />
      </label>
      <label>
        Message
        <textarea name="message" required />
      </label>
      <button type="submit">Send</button>
    </form>
  );
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminProvider } from "@7ovr/ui/provider";
import { SignIn, AccountMenu } from "@7ovr/ui/account";

test("the password screen and account menu use the same localized controls", () => {
  for (const [lang, language, theme, account] of [
    ["en", "Interface language", "Theme", "Account settings"],
    ["pl", "Język panelu", "Motyw", "Ustawienia konta"],
  ]) {
    const markup = renderToStaticMarkup(
      element(
        AdminProvider,
        { lang },
        element(SignIn, { passwordId: "crm-password", maxLength: 1024 }),
        element(AccountMenu),
      ),
    );
    assert.ok(markup.includes('aria-label="' + language + '"'));
    assert.ok(markup.includes('aria-label="' + theme + '"'));
    assert.ok(markup.includes('aria-label="' + account + '"'));
    assert.match(markup, /id="crm-password"/);
    assert.match(markup, /maxLength="1024"/i);
  }
});

test("failed sign-in points to one destructive alert without exposing markup", () => {
  const markup = renderToStaticMarkup(
    element(SignIn, { passwordId: "editor-password", error: "Try <again>" }),
  );
  assert.match(markup, /aria-describedby="editor-password-error"/);
  assert.match(markup, /id="editor-password-error"/);
  assert.equal(markup.match(/role="alert"/g)?.length, 1);
  assert.match(markup, /<h1[^>]*>Sign in<\/h1>/);
  assert.match(markup, /data-slot="alert-title"[^>]*>Sign-in failed</);
  assert.match(markup, /data-slot="alert-description"[^>]*>Try &lt;again&gt;</);
  assert.match(markup, /role="alert"[^>]*><svg[^>]*aria-hidden="true"/);
});

test("expiry is a localized status and only password validation marks the field invalid", () => {
  for (const [lang, notice] of [
    ["en", "Your session ended"],
    ["pl", "Sesja zakończyła się"],
  ]) {
    const render = (props) =>
      renderToStaticMarkup(
        element(
          AdminProvider,
          { lang },
          element(SignIn, { passwordId: "login", error: "", ...props }),
        ),
      );
    const expired = render({ expired: true });
    assert.ok(expired.includes(notice));
    assert.match(expired, /role="status"/);
    assert.match(expired, /aria-describedby="login-notice"/);
    assert.doesNotMatch(expired, /aria-invalid=|role="alert"/);
    const network = render({ error: "Offline", expired: true });
    assert.match(network, /role="alert"/);
    assert.doesNotMatch(network, /aria-invalid=/);
    const missing = render({ failure: "session", expired: true });
    assert.match(missing, /role="alert"/);
    assert.ok(missing.includes(lang === "pl" ? "pliki cookie" : "cookies are allowed"));
    assert.doesNotMatch(missing, /aria-invalid=|role="status"/);
    const wrong = render({ failure: "password" });
    assert.match(wrong, /aria-invalid="true"/);
  }
});

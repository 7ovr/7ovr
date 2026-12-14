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

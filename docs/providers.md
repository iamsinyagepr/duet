---
path: /docs/providers
nav: "Providers"
group: "Tools"
title: "Providers | Duet"
description: "Data sources beyond Http(...), and the Upskale provider."
order: 12
---

# Providers

Core Duet reads any API through `Http(...)`. A provider adds named sources with known types, which the checker holds pages to.

## Upskale

The `upskale` provider reads an [Upskale](https://upskalelabs.dev) business's API: its stores, menus, products and orders (`Tenant.…`), and the visitor's own cart, location, checkout and session (`Client.…`). It also brings the storefront components.

```json
{ "providers": { "upskale": { "api": "https://api.example.com", "store": "green-basket" } } }
```

Leave `api` empty and the project runs on sample data. `store` pins an app to one store; without it, the app opens on a store picker.

| Source | Type |
| --- | --- |
| `Tenant.store(store:)` | `Store` |
| `Tenant.menu(store:)` | `Menu` |
| `Tenant.stores(q:, city:, cuisine:, limit:)` | `Store[]` |
| `Tenant.product(id:)` | `Product` |
| `Tenant.products(store:, category_id:, limit:)` | `Product[]` |
| `Tenant.categories(store:)` | `Category[]` |
| `Tenant.reviews(store:, limit:)` | `OrderReview[]` |
| `Tenant.me()` | `Me (signed in, client only)` |
| `Tenant.history(limit:)` | `Order[] (signed in, client only)` |
| `Client.cart()` | `Cart` |
| `Client.store()` | `Store` |
| `Client.checkout()` | `ClientCheckout` |
| `Client.session()` | `Session` |

Signed-in sources are the visitor's own, so only the browser or the app can ask for them, and they go in `usingClient`.

## Your own sign-in

The `auth` provider signs visitors in with your own API, in place of a shop's: `SignIn`, `SignUp` and `SignOut` go to it, `Client.session()` says who's signed in, and an `Http(…, auth: true)` import is sent with their token.

```json
{
  "providers": {
    "auth": {
      "signIn": "https://api.example.com/auth/login",
      "signUp": "https://api.example.com/auth/register",
      "me": "https://api.example.com/me",
      "signOut": "https://api.example.com/auth/logout",
      "token": "token",
      "user": "user"
    }
  }
}
```

```duet
usingClient(
  session<Session>(src: Client.session()),
  notes<Json[]>(src: Http(url: "https://api.example.com/notes", auth: true)),
)

If(condition: session.signed_in, then: Text(child: "Hello ${session.user.name}"), else:
  Form(id: "login", onSubmit: SignIn(), child: Column(children: [
    TextField(name: "email", label: "Email"),
    TextField(name: "password", label: "Password", type: InputType.password),
    SubmitButton(label: "Sign in"),
    If(condition: session.error != null, then: Text(child: session.error)),
  ])))
```

- `signIn` is posted `{ email, password }` (`signUp` the same, with `name`). The answer's `token` (or the path you name) is the session, and `user` is who it's for. Without `user`, `me` is asked, with the token as `Authorization: Bearer`.
- On a website, the site's own server signs in (`/studio-auth/…`) and keeps the token in an HttpOnly cookie, so no page script can read it. It sends the token with `auth: true` imports, on the server too. The apps keep it in the device's secure storage.
- The website draws a page signed out on the server, then as the visitor once their session is known. Signing in or out asks every import again.

## Writing a provider

Providers are compiled into the CLI for now. Upskale's is the model for one: its sources, their parameters and the types they answer with. If you'd like to add one for your API, [open an issue](https://github.com/iamsinyagepr/duet/issues) describing it.

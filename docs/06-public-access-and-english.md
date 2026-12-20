# Phase 6 · Public access and English

Requested by Antonio Locandro on December 19 and 20, 2026: view maps without signing in, English by default, the name FLYGHT7 in the domain too, and the code in `FLYGHT7/qAeroWeb`.

## Public access

- Each project has a **Public** checkbox, off by default. An Admin and the project's creator can change it, the same people who can delete the project.
- Without an account, people can read the list of public projects, each one of them and its layers. Everything else still requires a session.
- Without an account, a private project answers 401, the same as one that does not exist.
- The site opens on the map, with a **Sign in** button. If there is nothing to show, the map is empty. If a session expires, the sign-in screen appears.
- Signed-in accounts also see public projects, only for viewing unless they have another permission.
- Each project has its own address, `?project=<name>`, which can be copied from the **Project** panel. The address gives no access: a private project still asks for an account.

A single public project fixed in the configuration was ruled out, because changing it would mean going into the server.

## English by default

- The viewer opens in English for everyone. A button changes it to Spanish, and the browser remembers the choice.
- The English text is the key and `spanish.ts` holds the translation. Type checking fails if one is missing. Two languages do not need a library.
- The API translates its errors and warnings according to `Accept-Language`, which the web app sends with the chosen language.
- Project and layer names, attributes and notices are data, and are not translated. The pilot projects are written in English.
- Code comments, server commands and documents are in English.

# Webapp

Run instructions for:

- Development using the Dev Container
- Production using GitHub workflow-built images

## Service Wiring

- Webapp -> Rasa REST API (chat, history, tracker)
- Webapp -> Action callback receiver (`/api/rasa/long-task-callback`)
- Action -> Webapp secured proxy (`/api/rasa-proxy`)
- Webapp -> external upstream APIs (GraphQL/analytics and CVA)
- Webapp -> Keycloak for authentication

## Required Environment Variables

- `NEXTAUTH_SECRET`
- `NEXTAUTH_URL`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `KEYCLOAK_ISSUER`
- `RASA_URL_LIST` (example: `en=http://rasa:5005`)
- `ACTION_CLIENT_ID` (Action's Keycloak service-account client ID; must match Action's own `KEYCLOAK_CLIENT_ID`)
- `RASA_PROXY_TARGETS` (must include `graphql`; usually also `analytics`)

If feedback is enabled:

- `MESSAGE_FEEDBACK_ENABLED=true`
- `FEEDBACK_REPORTER_SALT` (required)

If interaction logging is enabled (separate, stricter feature -- admin-controlled
full-turn chat capture for specific real users, see `INTERACTION_LOG_ENABLED`):

- `INTERACTION_LOG_ENABLED=true`
- `INTERACTION_LOG_ADMIN_EMAILS` and/or `INTERACTION_LOG_ADMIN_ROLES` (Keycloak realm roles; at least one required)
- `INTERACTION_LOG_PSEUDONYM_SALT` (required only if an admin ever enables pseudonymous storage)

## Development (Dev Container)

1. Open this repository in VS Code.
2. Reopen in container.
3. Start dev server:

```bash
pnpm dev
```

The dev container definition is in `.devcontainer/Dockerfile`.

## Production (Workflow-built image)

CI builds an image for every commit on `main` once its tests pass, and Trivy scans it. A release tag `vX.Y.Z` gives that same image the version; nothing is rebuilt.

Tags:

- `ghcr.io/<org>/webapp:X.Y.Z`: a release
- `ghcr.io/<org>/webapp:sha-<commit>`: the build of one commit
- `ghcr.io/<org>/webapp:main`: the latest build of `main`

The deployment sets `WEBAPP_VERSION` to the release it runs; `/version` reports it with the commit and build date baked into the image.

Run example:

```bash
docker run --rm -p 3000:3000 \
  -e NEXTAUTH_SECRET=<secret> \
  -e NEXTAUTH_URL=https://<public-webapp-url> \
  -e KEYCLOAK_CLIENT_ID=<id> \
  -e KEYCLOAK_CLIENT_SECRET=<secret> \
  -e KEYCLOAK_ISSUER=https://<issuer>/realms/<realm> \
  -e RASA_URL_LIST=en=http://rasa:5005 \
  -e ACTION_CLIENT_ID=<action-client-id> \
  -e RASA_PROXY_TARGETS='{"graphql":"https://<host>","analytics":"https://<host>"}' \
  ghcr.io/<org>/webapp:X.Y.Z
```

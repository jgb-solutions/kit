# Speed's HTTP API, copied

`speed.json` is a copy of the OpenAPI spec the Speed service generates from its own code, with the same content
as the service's repository at commit `5b8ae75` (only the formatting differs). The service owns it: changes are made there first, then
copied here, and `bun run generate` rewrites `src/speed/gen/openapi.ts` from it (openapi-typescript). CI
fails if the generated types no longer match this file.

# Speed's HTTP API, copied

`speed.json` is a copy of the OpenAPI spec the Speed service generates from its own code, taken unchanged
from the service's repository at commit `5874dea`. The service owns it: changes are made there first, then
copied here, and `bun run generate` rewrites `src/speed/gen/openapi.ts` from it (openapi-typescript). CI
fails if the generated types no longer match this file.

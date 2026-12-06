# Speed's API, copied

`speed/socialcards/v1/social_cards.proto` is a copy of the Speed service's own definition (package
`speed.socialcards.v1`), taken unchanged from the service's repository at commit `dbcbe91` (its main, with the optional `address` fields). The service owns
it: changes are made there first, then copied here, and `bun run generate` rewrites `src/speed/gen/` from it
(buf and protobuf-es's `protoc-gen-es`). CI fails if the generated code no longer matches this file.

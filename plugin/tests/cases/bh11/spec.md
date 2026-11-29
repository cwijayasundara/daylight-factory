# Spec (recorded from the bh8/bh11 brownfield PRD, split per the ownership lint: no AC spans two tasks)

- **AC-1** [test] the HTTP handler parses a JSON body and echoes the parsed fields.
- **AC-7** [test] the router serves the configured routes and returns 404 otherwise.
- **AC-13** [test] configuration is read from the environment with a documented default.
- **AC-18** [test] the container image builds from the committed Dockerfile with no local state.
- **AC-17** [run] `docker compose up` serves the app and the health endpoint responds ok.
- **AC-19** [run] the smoke script exits 0 against the running service.
- **AC-20** [run] the smoke script exits non-zero and prints the failing check when the service is broken.

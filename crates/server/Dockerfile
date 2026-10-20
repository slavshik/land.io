# The game server's image (ADR 130). Built from the repository root, which
# holds the workspace: `docker build -f crates/server/Dockerfile .`
FROM rust:1.98.1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY crates ./crates
RUN cargo build --release --locked -p paper-io-server

# reqwest verifies TLS with its bundled roots, so the runtime needs no
# certificate package: the slim base as it is.
FROM debian:bookworm-slim
COPY --from=build /src/target/release/paper-io-server /usr/local/bin/paper-io-server
ENV PORT=8080
EXPOSE 8080
USER nobody
CMD ["paper-io-server"]

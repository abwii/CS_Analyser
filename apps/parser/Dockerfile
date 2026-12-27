FROM rust:1-bookworm AS build

# Same protoc version as CI: demoparser2's build script compiles the CS2
# protobuf definitions, and Debian's packaged protoc is too old for them.
ARG PROTOC_VERSION=23.4
RUN apt-get update \
  && apt-get install -y --no-install-recommends cmake unzip \
  && rm -rf /var/lib/apt/lists/* \
  && case "$(uname -m)" in x86_64) arch=x86_64 ;; aarch64) arch=aarch_64 ;; *) echo "unsupported architecture" >&2; exit 1 ;; esac \
  && curl -fsSL -o /tmp/protoc.zip "https://github.com/protocolbuffers/protobuf/releases/download/v${PROTOC_VERSION}/protoc-${PROTOC_VERSION}-linux-${arch}.zip" \
  && unzip -q /tmp/protoc.zip -d /usr/local \
  && chmod -R a+rX /usr/local/bin/protoc /usr/local/include/google \
  && rm /tmp/protoc.zip

WORKDIR /src
COPY . .
RUN cargo build --release --locked --bin parser

FROM debian:bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --uid 10001 --no-create-home app
COPY --from=build /src/target/release/parser /usr/local/bin/parser
USER app
ENTRYPOINT ["parser"]

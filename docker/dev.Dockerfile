# Dev/test image: Node 20 + GnuCOBOL 3.x. Used to run the oracle and equivalence tests.
FROM node:20-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends gnucobol3 \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

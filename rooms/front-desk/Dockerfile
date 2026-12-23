# The front desk: the room where the agent's own commands run.
# It gets the payments ledger. It never gets a W-9.
FROM ubuntu:24.04
RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends bash ca-certificates curl python3 procps iproute2 >/dev/null \
 && apt-get clean \
 && (userdel -r ubuntu 2>/dev/null || true) \
 && groupadd -g 1000 elf && useradd -m -u 1000 -g 1000 -s /bin/bash elf \
 && mkdir -p /sandbox/workspace /sandbox/agent && chown -R elf:elf /sandbox
COPY --chmod=755 irs-limit /usr/local/bin/
WORKDIR /sandbox
USER elf
CMD ["sleep", "infinity"]

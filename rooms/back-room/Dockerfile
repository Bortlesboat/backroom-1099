# The back room: the only place that ever opens a W-9.
# Its policy has no network section, so nothing in here can reach anything.
FROM python:3.13-slim
RUN pip install --no-cache-dir --quiet pypdf==6.21.4 \
 && groupadd -g 1000 clerk && useradd -M -u 1000 -g 1000 -s /usr/sbin/nologin clerk \
 && mkdir -p /vault && chown clerk:clerk /vault && chmod 700 /vault
COPY --chown=root:root scripts/ /opt/backroom/
WORKDIR /vault
USER clerk
CMD ["sleep", "infinity"]

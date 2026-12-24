# syntax=docker/dockerfile:1
# Lokales Sprachdiktat der Praxura-Box (optional). Nur x86-64 — so sind auch die Server der Praxen.
# Das Modell liegt fest im Image: zur Laufzeit wird nichts nachgeladen, der Dienst hat kein Internet.
ARG BASIS=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

FROM ${BASIS} AS pakete
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM ${BASIS}
# Modell zuerst: ändert sich nur der Code, laden die Kunden diese große Schicht nicht erneut.
# Feste Revision + Prüfsumme: ein ausgetauschtes Modell bricht den Bau ab.
ADD --checksum=sha256:75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f --chmod=644 https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/encoder.int8.onnx /modell/encoder.int8.onnx
ADD --checksum=sha256:0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5 --chmod=644 https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/decoder.int8.onnx /modell/decoder.int8.onnx
ADD --checksum=sha256:cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98 --chmod=644 https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/joiner.int8.onnx /modell/joiner.int8.onnx
ADD --checksum=sha256:d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d --chmod=644 https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/tokens.txt /modell/tokens.txt
RUN chmod 755 /modell
WORKDIR /app
COPY --from=pakete /app/node_modules ./node_modules
COPY package.json server.mjs wav.mjs LIZENZEN.txt ./
ENV NODE_ENV=production MODELL_DIR=/modell PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node","server.mjs"]

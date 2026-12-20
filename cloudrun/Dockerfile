# Ảnh Cloud Run. Dockerfile nằm trong cloudrun/, không đặt ở gốc repo.
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY api ./api
COPY services ./services
COPY config ./config
COPY cloudrun/server.js ./cloudrun/server.js
COPY public/data/gba/apartments.json ./public/data/gba/apartments.json
COPY public/data/gba/pop-nha.json ./public/data/gba/pop-nha.json
COPY public/data/gba/qh-hientrang.json ./public/data/gba/qh-hientrang.json
COPY scripts/data/parcel-infra/rows.json ./scripts/data/parcel-infra/rows.json
# projectStore, bldgAdditions, bldgFloors nạp các module này lúc chạy. Thiếu file thì /api/gee 500.
COPY public/js/projectNames.js ./public/js/projectNames.js
COPY public/js/bldgAdditions.js ./public/js/bldgAdditions.js
COPY public/js/bldgParts.js ./public/js/bldgParts.js
COPY public/js/bldgFloorEdits.js ./public/js/bldgFloorEdits.js
COPY public/js/theoDoiDoThiCore.js ./public/js/theoDoiDoThiCore.js
COPY public/data/theo-doi-do-thi.json ./public/data/theo-doi-do-thi.json
COPY public/js/touchGroups.js ./public/js/touchGroups.js
COPY public/data/infra-touch-groups.json ./public/data/infra-touch-groups.json
# landDedupe.loadLandIndex (publishSchemeDraw). ~76 KiB; thiếu → ENOENT trên /app.
COPY public/data/su-dung-dat-index.json ./public/data/su-dung-dat-index.json

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080
CMD ["node", "cloudrun/server.js"]

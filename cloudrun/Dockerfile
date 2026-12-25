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
# projectNames → planKey → supersededSchemes (getProjectIndex / namesOfProject).
COPY public/js/planKey.js ./public/js/planKey.js
COPY public/js/supersededSchemes.js ./public/js/supersededSchemes.js
COPY public/js/bldgAdditions.js ./public/js/bldgAdditions.js
COPY public/js/bldgParts.js ./public/js/bldgParts.js
COPY public/js/bldgFloorEdits.js ./public/js/bldgFloorEdits.js
COPY public/js/touchGroups.js ./public/js/touchGroups.js
# bldgAdditions.js import geodesicAreaM2 từ workers/lib/measure.js
COPY public/js/workers/lib/measure.js ./public/js/workers/lib/measure.js
COPY public/data/infra-touch-groups.json ./public/data/infra-touch-groups.json
# landDedupe.loadLandIndex (publishSchemeDraw). ~76 KiB; thiếu → ENOENT trên /app.
COPY public/data/su-dung-dat-index.json ./public/data/su-dung-dat-index.json

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080
CMD ["node", "cloudrun/server.js"]

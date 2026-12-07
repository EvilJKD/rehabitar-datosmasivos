FROM node:24-alpine AS dependencies

WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html
RUN printf '\n==============================================================================\n  RE-HABITAR PoC - Frontend listo\n  Usa el puerto del Frontend en tu navegador: http://localhost:4200\n==============================================================================\n\n' \
 && printf '#!/bin/sh\necho "=============================================================================="\necho "  RE-HABITAR PoC - Frontend listo"\necho "  Abre la aplicacion en el puerto del Frontend: http://localhost:4200"\necho "=============================================================================="\n' > /docker-entrypoint.d/99-frontend-url.sh \
 && chmod +x /docker-entrypoint.d/99-frontend-url.sh
EXPOSE 80

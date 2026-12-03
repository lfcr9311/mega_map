FROM node:24-slim AS build
ARG BASE_PATH=/
ARG API_URL=""
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ENV VITE_API_URL=$API_URL \
    VITE_BASE=$BASE_PATH
RUN npm run build

FROM nginx:1.27-alpine
ARG BASE_PATH=/
ARG NGINX_CONF=nginx.conf
COPY ${NGINX_CONF} /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html${BASE_PATH}

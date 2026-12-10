FROM node:22-slim AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# 프로젝트 ID는 비밀 값이 아니다. 비어 있으면 Clarity를 넣지 않는다.
ARG CLARITY_PROJECT_ID=
ENV VITE_CLARITY_ID=$CLARITY_PROJECT_ID
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html

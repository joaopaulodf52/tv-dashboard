FROM node:26-alpine
WORKDIR /app
COPY server.js proxy.js contas.js ./
COPY public ./public
COPY complemento ./complemento
# /dados: contas, paineis com versoes e midia (monte um volume gravavel pelo uid 1000)
RUN mkdir -p /dados && chown node:node /dados
ENV NODE_ENV=production PORT=3000 DADOS_DIR=/dados
USER node
EXPOSE 3000
VOLUME /dados
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "server.js"]

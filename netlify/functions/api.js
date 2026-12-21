const express = require("express");
const serverless = require("serverless-http");
const { app: storeApp } = require("../../server");

const functionApp = express();
functionApp.use((request, _response, next) => {
  request.url = request.url.replace(/^\/\.netlify\/functions\/api/, "");
  next();
});
functionApp.use(storeApp);

exports.handler = serverless(functionApp);

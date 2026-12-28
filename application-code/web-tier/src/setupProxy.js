const { createProxyMiddleware } = require('http-proxy-middleware');

// Used by `npm start` only. Does what NGINX does on AWS: sends /api/* to the
// app tier and removes the /api prefix.
module.exports = function (app) {
  app.use('/api', createProxyMiddleware({
    target: 'http://localhost:4000',
    pathRewrite: { '^/api': '' },
  }));
};

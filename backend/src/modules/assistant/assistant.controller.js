const assistantService = require('./assistant.service');

async function getSuggestions(req, res, next) {
  try {
    const result = await assistantService.getSuggestions(req.user || null);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function chat(req, res, next) {
  try {
    const result = await assistantService.chat(req.user || null, req.body || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getSuggestions,
  chat,
};

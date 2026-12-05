const categoriesService = require('./categories.service');

async function getCategories(req, res, next) {
  try {
    const result = await categoriesService.listActiveCategories();
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getCategories,
};

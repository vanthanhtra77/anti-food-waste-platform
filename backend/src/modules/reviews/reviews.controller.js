const reviewsService = require('./reviews.service');

async function getReviews(req, res, next) {
  try {
    const result = await reviewsService.listReviews(req.query || {});
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function postReview(req, res, next) {
  try {
    const result = await reviewsService.createReview(req.user.id, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getReviews,
  postReview,
};

// People never see this field (views/partials/honeypot.ejs); spam bots fill it in.
const HONEYPOT_FIELD = 'homepage_url';

function looksLikeBot(body) {
  return Boolean(body?.[HONEYPOT_FIELD]);
}

module.exports = {
  looksLikeBot,
};

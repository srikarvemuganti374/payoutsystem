function toPaise(rupees) {
  if (typeof rupees !== 'number' || Number.isNaN(rupees)) {
    throw new Error('Amount must be a number');
  }
  return Math.round(rupees * 100);
}

function toRupees(paise) {
  return Number((paise / 100).toFixed(2));
}

module.exports = { toPaise, toRupees };

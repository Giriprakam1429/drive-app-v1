// Password rules, shared by the browser (tick boxes) and the server (validation).
(function (root) {
  const rules = [
    { id: 'length', label: 'At least 6 characters', test: (p) => p.length >= 6 },
    { id: 'caps', label: 'One capital letter (A-Z)', test: (p) => /[A-Z]/.test(p) },
    { id: 'number', label: 'One number (0-9)', test: (p) => /[0-9]/.test(p) },
    { id: 'special', label: 'One special character (!@#$...)', test: (p) => /[^A-Za-z0-9\s]/.test(p) },
  ];
  if (typeof module !== 'undefined') module.exports = rules;
  else root.PASSWORD_RULES = rules;
})(this);

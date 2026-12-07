/** One transient status line, used for errors and confirmations. */

const HIDE_AFTER = 4200;

export class Toaster {
  constructor(node) {
    this.node = node;
    this.timer = 0;
  }

  show(message, { duration = HIDE_AFTER } = {}) {
    if (!this.node) return;
    this.node.textContent = message;
    this.node.classList.add('show');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.node.classList.remove('show'), duration);
  }
}

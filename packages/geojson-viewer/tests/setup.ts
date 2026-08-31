import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Without `globals`, testing-library never registers its own afterEach, so
// every render would otherwise pile up in the same document.
afterEach(cleanup);

// jsdom has no dialog behaviour, only the element. Stub the two methods the
// component calls so it can use the real API rather than guarding for tests.
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
}

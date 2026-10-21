/**
 * Bootstrap dialogs built in JS for the editor's settings (categories,
 * opening hours, languages, ...). render(body, dialog) fills the body and may
 * be called again with dialog.refresh().
 */
import * as bootstrap from "bootstrap";
import { gettext } from "../../utils/locales.js";
import { element, icon } from "./ui.js";

export function openDialog({
  id,
  title,
  iconName,
  size = "modal-lg",
  render,
  footer = [],
  onHidden,
}) {
  let modalEl = document.getElementById(id);
  if (!modalEl) {
    modalEl = element("div", "modal fade");
    modalEl.id = id;
    modalEl.tabIndex = -1;
    modalEl.setAttribute("aria-hidden", "true");
    modalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title d-flex align-items-center gap-2"></h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body"></div>
          <div class="modal-footer"></div>
        </div>
      </div>`;
    modalEl
      .querySelector(".btn-close")
      .setAttribute("aria-label", gettext("Close"));
    document.body.appendChild(modalEl);
  }
  const dialogEl = modalEl.querySelector(".modal-dialog");
  dialogEl.className = `modal-dialog modal-dialog-scrollable ${size}`;
  const titleEl = modalEl.querySelector(".modal-title");
  titleEl.replaceChildren(icon(iconName), document.createTextNode(title));
  const body = modalEl.querySelector(".modal-body");
  const footerEl = modalEl.querySelector(".modal-footer");
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

  const dialog = {
    element: modalEl,
    body,
    hide: () => modal.hide(),
    refresh: () => {
      const scroll = body.scrollTop;
      body.replaceChildren();
      render(body, dialog);
      body.scrollTop = scroll;
    },
  };

  footerEl.replaceChildren();
  const close = element("button", "btn btn-secondary", gettext("Close"));
  close.type = "button";
  close.dataset.bsDismiss = "modal";
  for (const entry of footer) footerEl.appendChild(entry(dialog));
  footerEl.appendChild(close);

  const hidden = () => {
    modalEl.removeEventListener("hidden.bs.modal", hidden);
    onHidden?.();
  };
  modalEl.addEventListener("hidden.bs.modal", hidden);

  dialog.refresh();
  modal.show();
  return dialog;
}

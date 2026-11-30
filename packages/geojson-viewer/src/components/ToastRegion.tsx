import { Toaster } from "sonner";

// The map only ever raises errors, so that is the only variant dressed here.
const minimalToastOptions = {
  unstyled: true,
  classNames: {
    toast: "map-toast",
    content: "map-toast__content",
    title: "map-toast__title",
    error: "map-toast--error",
  },
};

export function ToastRegion() {
  return (
    <Toaster
      position="top-center"
      gap={6}
      icons={{ error: null }}
      toastOptions={minimalToastOptions}
    />
  );
}

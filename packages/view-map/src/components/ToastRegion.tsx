import { Toaster } from "sonner";

const textOnlyToastIcons = {
  success: null,
  info: null,
  warning: null,
  error: null,
  loading: null,
};

const minimalToastOptions = {
  unstyled: true,
  classNames: {
    toast: "map-toast",
    content: "map-toast__content",
    title: "map-toast__title",
    success: "map-toast--success",
    info: "map-toast--info",
    warning: "map-toast--warning",
    error: "map-toast--error",
  },
};

export function ToastRegion() {
  return (
    <Toaster
      position="top-center"
      gap={6}
      icons={textOnlyToastIcons}
      toastOptions={minimalToastOptions}
    />
  );
}

import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";

import {
  changeEmailInput,
  changePasswordInput,
  revokeSessionInput,
  socialProviderInput,
  setPasswordInput,
  updateNameInput,
} from "./schemas";
import * as service from "./service";

export const getAccount = createServerFn({ method: "GET" }).handler(() =>
  service.getAccount(getRequestHeaders()),
);

export const updateName = createServerFn({ method: "POST" })
  .validator(updateNameInput)
  .handler(({ data }) => service.updateName(getRequestHeaders(), data.name));

export const uploadAvatar = createServerFn({ method: "POST" })
  .validator((data: FormData) => {
    const file = data instanceof FormData ? data.get("file") : null;
    if (!(file instanceof File)) throw new Error("Choose a picture to upload.");
    return file;
  })
  .handler(({ data }) => service.uploadAvatar(getRequestHeaders(), data));

export const removeAvatar = createServerFn({ method: "POST" }).handler(() =>
  service.removeAvatar(getRequestHeaders()),
);

export const changeEmail = createServerFn({ method: "POST" })
  .validator(changeEmailInput)
  .handler(({ data }) => service.changeEmail(getRequestHeaders(), data));

export const changePassword = createServerFn({ method: "POST" })
  .validator(changePasswordInput)
  .handler(({ data }) => service.changePassword(getRequestHeaders(), data));

export const setPassword = createServerFn({ method: "POST" })
  .validator(setPasswordInput)
  .handler(({ data }) => service.setPassword(getRequestHeaders(), data.newPassword));

export const disconnectSocial = createServerFn({ method: "POST" })
  .validator(socialProviderInput)
  .handler(({ data }) => service.disconnectSocial(getRequestHeaders(), data.provider));

export const revokeSession = createServerFn({ method: "POST" })
  .validator(revokeSessionInput)
  .handler(({ data }) => service.revokeSession(getRequestHeaders(), data.sessionId));

export const revokeOtherSessions = createServerFn({ method: "POST" }).handler(() =>
  service.revokeOtherSessions(getRequestHeaders()),
);

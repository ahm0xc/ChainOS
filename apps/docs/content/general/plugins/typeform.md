---
title: Typeform
description: Start workflows from form responses, and read and manage forms and responses.
---

The Typeform plugin starts workflows when someone answers a form, reads responses and uploaded files, and creates and changes forms.

## Set up

::steps

:::step{title="Open your personal tokens"}
Sign in to Typeform and open your [Personal tokens page](https://admin.typeform.com/account#/section/tokens). It is also in your account menu, under **Account**, then **Personal tokens**.
:::

:::step{title="Generate a token"}
Choose **Generate a new token** and enter a name, such as `ChainOS`. Pick the scopes. Choose the ones your nodes need, as listed with each node below. As a start, choose `forms:read` and `responses:read` to read, `forms:write` and `responses:write` to change things, and `webhooks:write` for the trigger. Always add `accounts:read`, which **Test** needs, and `workspaces:read`. Choose **Generate token** and copy it. It starts with `tfp_`.

::::danger
Typeform shows the token only once.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Typeform**. Paste the token into **Personal access token**. Choose **Test**, then **Add plugin**.

::::note
If your Typeform account is in the EU data center, enter its address in **API address**. Leave it empty otherwise. See [Good to know](#good-to-know).
::::

:::

::

## Trigger: New Response

Starts a workflow when someone submits a form.

ChainOS adds the webhook to the form when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- the `webhooks:write` scope on the token
- a [public address](/self-hosted/public-address/) that Typeform can reach over HTTPS

| Field         | Options                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| **Form ID**   | The ID in the form's address, such as `abc123` in `form.typeform.com/to/abc123`. |
| **Responses** | Submitted responses, Partial responses, or both.                                 |

Partial responses are sent when someone leaves a form without submitting it. They need a Typeform plan that includes them.

```json
{
  "eventId": "...",
  "eventType": "form_response",
  "isPartial": false,
  "formId": "abc123",
  "formTitle": "Customer feedback",
  "id": "...",
  "landedAt": "...",
  "submittedAt": "...",
  "answers": [
    {
      "fieldId": "...",
      "ref": "plan",
      "title": "Which plan are you on?",
      "type": "dropdown",
      "value": "Pro"
    }
  ],
  "byRef": { "plan": "Pro" },
  "byTitle": { "Which plan are you on?": "Pro" },
  "hidden": { "source": "newsletter" },
  "variables": { "score": 4 },
  "score": 4,
  "ending": { "id": "...", "ref": "..." }
}
```

`byTitle` maps each question's title to its answer, and `byRef` does the same with the question's ref, which stays the same when you reword the question. `payload` holds the full Typeform payload.

Every request is checked against the signature Typeform adds, so only the webhook ChainOS set up can start the workflow. Typeform can deliver a response twice. Use `eventId` to skip repeats.

## Actions

| Node                     | What it does                                                             | Scope             |
| ------------------------ | ------------------------------------------------------------------------ | ----------------- |
| **List Responses**       | Reads the responses of a form, filtered by date, text and status.        | `responses:read`  |
| **Get Response**         | Reads one response by its id.                                            | `responses:read`  |
| **Delete Responses**     | Deletes up to 1000 responses for good.                                   | `responses:write` |
| **Download File**        | Downloads a file from a file upload answer.                              | `responses:read`  |
| **List Forms**           | Lists forms, or searches them by title.                                  | `forms:read`      |
| **Get Form**             | Reads a form and a flat list of its questions.                           | `forms:read`      |
| **Create Form**          | Creates a form, empty or with questions given as JSON.                   | `forms:write`     |
| **Duplicate Form**       | Copies a form with its questions, logic and design.                      | `forms:write`     |
| **Update Form**          | Renames a form, opens or closes it, or moves it to another workspace.    | `forms:write`     |
| **Set Question Choices** | Replaces the options of a dropdown, multiple choice or ranking question. | `forms:write`     |
| **Delete Form**          | Deletes a form and its responses for good.                               | `forms:write`     |
| **Get Form Insights**    | Reads visits, completion rate and the drop-offs of each question.        | `forms:read`      |
| **List Workspaces**      | Lists workspaces, or searches them by name.                              | `workspaces:read` |

**List Responses** also needs `forms:read`, because it reads the form to name each answer. It returns:

```json
{ "count": 1, "total": 12, "hasMore": true, "items": [] }
```

Each item has the same `answers`, `byRef`, `byTitle`, `hidden`, `variables` and `score` as the trigger, plus `metadata` with the platform and browser.

## Answers

| Question                                      | Value                                     |
| --------------------------------------------- | ----------------------------------------- |
| Text, email, website, phone number, date      | Text                                      |
| Number, rating, opinion scale                 | A number                                  |
| Yes or no, legal                              | `true` or `false`                         |
| Dropdown, single choice, picture choice       | The label of the choice                   |
| Multiple choice with several answers, ranking | A list of labels                          |
| File upload                                   | A file URL. Pass it to **Download File**. |
| Payment                                       | `{ amount, last4, name, success }`        |

## Good to know

- List nodes return `count`, `hasMore` and `items`. **Most results** is 100 by default and 1000 at most.
- Typeform can take up to 30 minutes to list a new response. The trigger does not have this delay.
- **Form ID** also accepts the whole address of a form.
- **Delete Responses** splits ids on the lines and commas you type. An expression that is the whole field gives one id or a list, so a single text such as `a,b` is not split, and fails as an id.
- **Set Question Choices** finds the question by its title, ref or id. A choice whose label stays the same keeps its id, so logic that points at it keeps working.
- **Update Form** with **Close the form** stops new responses, which is useful once a form has enough of them.
- Accounts in the EU data center use another API address. Enter `https://api.eu.typeform.com`, or `https://api.typeform.eu` for accounts in the new EU data center.
- Typeform allows two requests a second for each account. ChainOS waits and tries again when it is told to slow down.
- After replacing the token, turn workflows with the trigger off and on again.

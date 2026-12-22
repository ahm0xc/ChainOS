---
title: YouTube
description: Search YouTube, read videos, channels and comments, and manage your own channel.
---

The YouTube plugin reads public YouTube data, and manages the videos and comments of your own channel.

## Set up

YouTube has two kinds of install. An account install can do everything, including changes to your channel. An API key install reads public data only, and is the quicker setup.

### Set up an account

The default scope is `https://www.googleapis.com/auth/youtube.force-ssl`.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/general/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the YouTube Data API v3"}
Open the [YouTube Data API v3 page](https://console.cloud.google.com/apis/library/youtube.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **YouTube**. Keep the **YouTube account** tab and leave the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Google"}
In Google Cloud, open **Google Auth platform**, then **Clients**, and open your client. Under **Authorized redirect URIs**, choose **Add URI**, paste the **Redirect URI** and choose **Save**. Skip this step if an earlier Google plugin already added it.
:::

:::step{title="Paste the client"}
Paste the **Client ID** and **Client secret**, or choose **Import from** to copy them from a Google plugin you already added.
:::

:::step{title="Connect"}
Choose **Connect with Google**, pick the Google account that owns your channel and allow the access it asks for.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

::::caution
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/general/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

### Set up an API key

::steps

:::step{title="Pick a project and turn on the API"}
Open the [Google Cloud console](https://console.cloud.google.com) and pick a project. [Create one](/general/plugins/google-cloud/#set-up-google-cloud) if you have none. Then open the [YouTube Data API v3 page](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and choose **Enable**.
:::

:::step{title="Create the key"}
Open the menu, choose **APIs & Services**, then **Credentials**. Choose **Create credentials**, then **API key**, and copy the key. It starts with `AIza`.

::::note
Recommended: choose **Edit API key**, then under **API restrictions** choose **Restrict key** and tick **YouTube Data API v3**.
::::

:::

:::step{title="Add it in ChainOS"}
Go to the **Plugins** tab, choose the **+** on **YouTube**, switch to the **YouTube API key** tab, paste the key and choose **Add plugin**.
:::

::

## Read nodes

Each read node exists twice in the node picker: under its plain name for an account install, and with **(API key)** after the name for an API key install.

| Node                     | What it does                                            |
| ------------------------ | ------------------------------------------------------- |
| **Search**               | Finds videos, channels or playlists.                    |
| **Get Video**            | Reads a video's details and statistics.                 |
| **Get Channel**          | Reads a channel's details and statistics.               |
| **List Channel Videos**  | Lists a channel's newest uploads.                       |
| **List Playlist Videos** | Lists the videos of a playlist, in order.               |
| **List Comments**        | Lists a video's comments, with up to five replies each. |

Fields that take a video or channel accept an id or a link. A channel can also be given as an `@handle`. With an account install, leaving the channel empty means your own channel.

## Channel nodes

These need a **YouTube account** install.

| Node                 | What it does                                                          |
| -------------------- | --------------------------------------------------------------------- |
| **Update Video**     | Changes a video's title, description, tags, category or visibility.   |
| **Set Thumbnail**    | Sets a video's thumbnail from a JPEG or PNG file value of up to 2 MB. |
| **Rate Video**       | Likes or dislikes a video, or removes your rating.                    |
| **Post Comment**     | Comments on a video.                                                  |
| **Reply to Comment** | Replies to a comment.                                                 |
| **Moderate Comment** | Publishes, holds or rejects a comment on your own video.              |

## Quota

YouTube gives each Google Cloud project 10,000 quota units a day. Most reads cost 1 or 2 units, but some nodes cost much more:

| Node                                   | Units |
| -------------------------------------- | ----- |
| **Search**                             | 100   |
| **Update Video**                       | 52    |
| **Post Comment**, **Reply to Comment** | 50    |

Prefer **List Channel Videos** over **Search** when you only need a channel's latest uploads.

## Good to know

- **Update Video** replaces a video's tags. It does not add to them.
- **Set Thumbnail** needs a verified channel.
- Rejecting a comment with **Moderate Comment** cannot be undone.
- Uploading a video is not supported yet.

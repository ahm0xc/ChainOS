---
title: YouTube
description: Search YouTube, read videos, channels and comments, and manage your own channel.
---

The YouTube plugin reads public YouTube data, and manages the videos and comments of your own channel.

## Install

| Install             | Fields                           | What it can do                                 |
| ------------------- | -------------------------------- | ---------------------------------------------- |
| **YouTube account** | **Client ID**, **Client secret** | Everything, including changes to your channel. |
| **YouTube API key** | **API key**                      | Read public data only.                         |

The account install signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/docs/general/plugins/overview/#google-plugins) and turn on the **YouTube Data API v3**. Its default scope is `https://www.googleapis.com/auth/youtube.force-ssl`.

An API key comes from Credentials in Google Cloud and starts with `AIza`. It is the quicker setup when you only need to read.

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
- Uploading a video is not supported, because files between nodes are limited to 5 MB.

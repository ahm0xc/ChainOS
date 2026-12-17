import { out } from "../output.ts";

const videoIdExample = "dQw4w9WgXcQ";
const channelIdExample = "UCuAXFkgsw1L7xaCfnd5JJOw";
const dateExample = "2026-01-15T09:30:00Z";
const videoUrlExample = `https://www.youtube.com/watch?v=${videoIdExample}`;
const thumbnailExample = `https://i.ytimg.com/vi/${videoIdExample}/maxresdefault.jpg`;

const hasMore = out.boolean("Whether YouTube has more results than were returned.");

export const videoOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the video.", videoIdExample)),
    url: out.nullable(out.string("The link to watch the video.", videoUrlExample)),
    title: out.nullable(out.string("The title of the video.")),
    description: out.nullable(out.string("The description of the video.")),
    channelId: out.nullable(
      out.string("The ID of the channel that owns the video.", channelIdExample),
    ),
    channelTitle: out.nullable(out.string("The name of the channel that owns the video.")),
    publishedAt: out.nullable(out.string("When the video was published.", dateExample)),
    tags: out.list(out.string(), "The tags of the video."),
    categoryId: out.nullable(out.string("The YouTube category number of the video.", "22")),
    thumbnail: out.nullable(out.string("The link of the largest thumbnail.", thumbnailExample)),
    duration: out.nullable(out.string("The length of the video as YouTube writes it.", "PT4M13S")),
    durationSeconds: out.nullable(out.number("The length of the video in seconds.", 253)),
    liveStatus: out.nullable(out.string("Whether the video is live, upcoming or neither.", "none")),
    privacyStatus: out.nullable(
      out.string("Who can see the video: public, unlisted or private.", "public"),
    ),
    madeForKids: out.nullable(out.boolean("Whether the video is marked as made for kids.")),
    viewCount: out.nullable(out.number("How many times the video was viewed.", 15230)),
    likeCount: out.nullable(out.number("How many likes the video has.", 842)),
    commentCount: out.nullable(out.number("How many comments the video has.", 57)),
  },
  "The video.",
);

export const channelOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the channel.", channelIdExample)),
    url: out.nullable(
      out.string("The link to the channel.", `https://www.youtube.com/channel/${channelIdExample}`),
    ),
    title: out.nullable(out.string("The name of the channel.")),
    description: out.nullable(out.string("The description of the channel.")),
    handle: out.nullable(out.string("The handle of the channel.", "@handle")),
    country: out.nullable(out.string("The country the channel is linked to.", "US")),
    publishedAt: out.nullable(out.string("When the channel was created.", dateExample)),
    thumbnail: out.nullable(out.string("The link of the channel picture.")),
    subscriberCount: out.nullable(
      out.number("How many subscribers the channel has. Empty when the channel hides it.", 12800),
    ),
    viewCount: out.nullable(out.number("How many views the channel has in total.", 1950000)),
    videoCount: out.nullable(out.number("How many videos the channel has.", 214)),
    uploadsPlaylistId: out.nullable(
      out.string("The ID of the playlist that holds every upload.", "UUuAXFkgsw1L7xaCfnd5JJOw"),
    ),
  },
  "The channel.",
);

const searchResult = out.object({
  type: out.string("What was found: video, channel or playlist.", "video"),
  id: out.nullable(out.string("The ID of the video, channel or playlist.", videoIdExample)),
  url: out.nullable(out.string("The link to the item.", videoUrlExample)),
  title: out.nullable(out.string("The title of the item.")),
  description: out.nullable(out.string("The start of the item's description.")),
  channelId: out.nullable(out.string("The ID of the channel it belongs to.", channelIdExample)),
  channelTitle: out.nullable(out.string("The name of the channel it belongs to.")),
  publishedAt: out.nullable(out.string("When the item was published.", dateExample)),
  thumbnail: out.nullable(out.string("The link of the largest thumbnail.", thumbnailExample)),
});

export const searchOutput = out.object(
  {
    results: out.list(searchResult, "The items that were found."),
    count: out.number("How many results were returned.", 10),
    hasMore,
  },
  "The search results.",
);

const playlistVideo = out.object({
  id: out.nullable(out.string("The ID of the video.", videoIdExample)),
  url: out.nullable(out.string("The link to watch the video.", videoUrlExample)),
  title: out.nullable(out.string("The title of the video.")),
  description: out.nullable(out.string("The description of the video.")),
  channelId: out.nullable(
    out.string("The ID of the channel that owns the video.", channelIdExample),
  ),
  channelTitle: out.nullable(out.string("The name of the channel that owns the video.")),
  publishedAt: out.nullable(out.string("When the video was published.", dateExample)),
  position: out.nullable(out.number("The place of the video in the list, starting at 0.", 0)),
  thumbnail: out.nullable(out.string("The link of the largest thumbnail.", thumbnailExample)),
});

const playlistFields = {
  videos: out.list(playlistVideo, "The videos in the list."),
  count: out.number("How many videos were returned.", 10),
  hasMore,
};

export const playlistVideosOutput = out.object(playlistFields, "The videos of the playlist.");

export const channelVideosOutput = out.object(
  {
    ...playlistFields,
    channelId: out.nullable(out.string("The ID of the channel.", channelIdExample)),
  },
  "The newest uploads of the channel.",
);

const commentFields = {
  id: out.nullable(out.string("The ID of the comment.", "UgzDE2tasfmrYLyNkGt4AaABAg")),
  text: out.nullable(out.string("The text of the comment.")),
  author: out.nullable(out.string("The name of the person who wrote it.")),
  authorChannelId: out.nullable(
    out.string("The ID of the channel of the person who wrote it.", channelIdExample),
  ),
  likeCount: out.nullable(out.number("How many likes the comment has.", 3)),
  publishedAt: out.nullable(out.string("When the comment was posted.", dateExample)),
  updatedAt: out.nullable(out.string("When the comment was last edited.", dateExample)),
  parentId: out.nullable(out.string("The ID of the comment this one replies to.")),
  moderationStatus: out.nullable(
    out.string("Whether the comment is published, held for review or rejected."),
  ),
};

export const commentOutput = out.object(commentFields, "The reply.");

const threadFields = {
  ...commentFields,
  videoId: out.nullable(out.string("The ID of the video the comment is on.", videoIdExample)),
  replyCount: out.number("How many replies the comment has.", 2),
  replies: out.list(out.object(commentFields), "The replies to the comment."),
};

export const threadOutput = out.object(threadFields, "The comment.");

export const commentsOutput = out.object(
  {
    comments: out.list(out.object(threadFields), "The comments on the video."),
    count: out.number("How many comments were returned.", 20),
    hasMore,
  },
  "The comments of the video.",
);

export const thumbnailOutput = out.object(
  {
    videoId: out.string("The ID of the video.", videoIdExample),
    thumbnail: out.nullable(out.string("The link of the largest thumbnail.", thumbnailExample)),
    thumbnails: out.object(
      {
        maxres: out.optional(out.string("The link of the largest size.")),
        standard: out.optional(out.string("The link of the standard size.")),
        high: out.optional(out.string("The link of the high quality size.")),
        medium: out.optional(out.string("The link of the medium size.")),
        default: out.optional(out.string("The link of the smallest size.")),
      },
      "A link for each size YouTube made.",
    ),
  },
  "The new thumbnail of the video.",
);

export const ratingOutput = out.object(
  {
    videoId: out.string("The ID of the video.", videoIdExample),
    rating: out.string("The rating that was set: like, dislike or none.", "like"),
  },
  "The rating you gave the video.",
);

export const moderationOutput = out.object(
  {
    commentId: out.string("The ID of the comment.", "UgzDE2tasfmrYLyNkGt4AaABAg"),
    status: out.string(
      "The new status of the comment: published, heldForReview or rejected.",
      "published",
    ),
  },
  "The comment and its new status.",
);

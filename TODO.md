# TODO

## YouTube plugin

- [ ] **Upload Video.** Deferred because files travel between nodes as base64 JSON capped at 5 MB (`maxHttpRequestBytes` and `maxHttpResponseBytes` in `packages/engine/src/types.ts`), which is smaller than almost any real video. It needs a way to move large files first, for example streaming from a source URL or a Drive file into YouTube's resumable upload (`POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable`) in chunks, without holding the whole file in a node output. The `youtube.force-ssl` scope the plugin asks for by default does not cover uploads, so the install will also need `youtube.upload`.

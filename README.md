# Channel Research

A read-only extension for the Claude desktop app that looks up public YouTube videos, channels and comments. It uses YouTube's official API with your own free key, so there is no subscription and no service in between.

It has no dependencies. It is made for Windows, macOS and Linux.

## What you can ask

- "Find Shorts about home coffee from the last 30 days, on channels under 10,000 subscribers."
- "Which of this channel's last 100 videos did far better than usual?"
- "Read the top comments on this video and tell me what people are asking for."

| Tool | What it gives |
|---|---|
| `search_videos` | Search results with views, views per day, channel size and views per subscriber |
| `channel_videos` | A channel's latest uploads, each compared with its usual video |
| `get_channels` | Subscribers, total views, video count, country and start date |
| `get_videos` | Full public details: numbers, tags, description, topics, AI label |
| `get_comments` | Top-level comments on a video |
| `popular_videos` | YouTube's most popular chart for a country (India unless you name another) |

## Install

1. In [Google Cloud](https://console.cloud.google.com/), make or pick a project and enable [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
2. Under [Credentials](https://console.cloud.google.com/apis/credentials), create an API key and restrict it to YouTube Data API v3.
3. Download `channel-research.mcpb` from [Releases](https://github.com/arun-genesis/channel-research/releases).
4. In the Claude desktop app, open Settings > Extensions > Advanced settings > Install Extension, choose the file and paste the key when asked. Never paste the key into a chat.

## Limits

100 searches and 10,000 lookups a day, free, reset at midnight Pacific time. Only `search_videos` uses searches. Each answer shows how many you have used through this tool.

## Numbers this tool works out

These are simple sums on YouTube's public numbers. They are not YouTube's own figures.

- **Shorts or long:** YouTube's API has no Shorts label. A video counts as a Short when it is upright or square and up to 3 minutes long, or up to 1 minute if it was uploaded before 15 October 2024.
- **timesTypical:** a video's views divided by the median for the same format among the uploads read. 5 means five times the usual.
- **viewsPerDay, likesPer100Views, viewsPerSubscriber, viewsPerVideo:** one number divided by the other.

## Your data

Your key is only sent to Google. The only file this tool saves is a daily count of its own requests, in `.channel-research` in your user folder. What it looks up goes to Claude as part of your conversation.

By using it you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms). Google's [Privacy Policy](https://policies.google.com/privacy) covers what Google does with the requests.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

[MIT](LICENSE). This is an independent project. It is not made, endorsed or supported by Google, YouTube or Anthropic.

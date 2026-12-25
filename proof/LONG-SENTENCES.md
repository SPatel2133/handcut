# The test that sank our earlier idea, Dec 25, 2026

Before Handcut we wanted to let people sign requests to an AI assistant. The rules were written and committed first. It needed 42 of 60. It got **14**.

- 60 real everyday requests that people had typed to a chatbot (from the public WildChat dataset, ODC-BY), 8 to 35 words.
- Signed by the avatar `default-female`, read by `iris.5.gaze`.
- Two separate AI graders, who did not know what was being tested, each said whether an assistant that got only the reading would do what the
  person wanted. Both had to say yes. They got all 20 hidden check items right and agreed on 77 of 80.

| Words in the request | Good enough to act on |
|---|---|
| 8 to 14 | 9 of 30 |
| 15 to 22 | 5 of 15 |
| 23 and more | 0 of 15 |

The loss can come from the avatar, from the reader, or from both. This test can't tell. A second signer was planned and not graded, because
the first had already failed.

**What Handcut took from it.** Don't build on a sentence being read correctly. Handcut only needs a reading to be closer to its own line of
the script than to the other lines.

The requests themselves are not in this repository, because strangers wrote them and one of them gives a name.

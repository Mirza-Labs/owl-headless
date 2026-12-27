# marrow, with changes

This is [marrow](https://github.com/keonik/marrow) 0.1.1 by its authors, commit `b2fedb787aa583e7c8e52dab8bd91feda8c3033e`, without its tests and tools. MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE).

It is here and not fetched, because pages could end the engine or hold it up. Changed for owl-engine, each marked with `owl:` in the code:

| File | Before | Now |
| --- | --- | --- |
| `input.blood`, `prescan` | A comment that begins at byte 1023 of a page without a named encoding ended the program | The search ends there |
| `tokenizer.blood`, `tk_text_run` and `tk_raw_token` | For every `&` that begins no letter, all text before it was copied once more: 6 MB of `& ` held the engine up for more than 40 seconds | Copied once |
| `names_table.blood`, `nm_add` | Each name of a tag or attribute that HTML does not know takes about 220 bytes: 18 MB of them took 760 MB | After 200,000 all others count as the same name |

When a newer marrow has these, use it again in `package.blood` and delete this folder.

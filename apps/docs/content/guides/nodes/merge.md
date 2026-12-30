---
title: Merge
description: Bring branches back together and combine what they returned.
---

The Merge node waits for the branches connected to it, then combines their results into one output. Use it to join two lists on a shared field, to collect the results of branches that ran side by side, or to carry on with whichever side of an If ran.

Any node waits for all of its incoming connections before it runs. Merge is the one that also combines their data.

## Inputs

A Merge has two inputs to start with and takes up to 10. Each one is a connection point on the left of the node, and each takes one connection.

| Field     | Notes                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------- |
| **Name**  | Letters, numbers and underscores. Rename `input_1` to what it holds, such as `orders`.              |
| **Value** | Empty uses the whole output of the connected node. Fill it in to use a part of it or to reshape it. |

An HTTP Request returns `{ status, headers, body }`, so to merge the list inside it, set the value:

```text
{{ nodes.http_1.body.items }}
```

Most modes work on items. A list gives its items, any other value counts as one item, and `null` counts as none.

## Modes

| Mode                    | Output                                                         |
| ----------------------- | -------------------------------------------------------------- |
| **Append**              | One list with the items of every input, in input order.        |
| **Keyed by input name** | One object with a field for each input.                        |
| **Match by field**      | A list of items joined on a field they share.                  |
| **Match by position**   | A list where the first items are joined, then the second ones. |
| **All combinations**    | A list with every pairing of one item from each input.         |
| **Choose one input**    | The value of one input, unchanged.                             |

### Append

```json
[{ "id": 1 }, { "id": 2 }, { "id": 3 }]
```

The order follows the inputs from top to bottom, not which branch finished first.

### Keyed by input name

Keeps the inputs apart, so the next node reads each by name:

```json
{ "orders": [{ "id": 1 }], "customer": { "name": "Ada" } }
```

```text
{{ nodes.merge_1.customer.name }}
```

An input that did not arrive is `null`.

### Match by field

Joins the items that hold the same value in a field, the way a database join does.

| Field                              | Notes                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Match on**                       | The field, such as `email` or `customer.id`. Separate several fields with commas.                  |
| **Match field** on an input        | Set it when that input calls the field something else, such as `customerId`.                       |
| **Keep**                           | Which items come out. See below.                                                                   |
| **When several items match**       | **Return every pairing** gives one item per pair. **Use the first match** uses one item per input. |
| **When inputs share a field name** | Which value wins. See [Shared field names](#shared-field-names).                                   |

| Keep                              | Result                                                          |
| --------------------------------- | --------------------------------------------------------------- |
| **Items found in every input**    | An inner join. Items with no partner are dropped.               |
| **All items**                     | An outer join. Items with no partner are kept as they are.      |
| **Every item of the first input** | A left join. Put another input first to keep its items instead. |
| **Items missing from an input**   | Only the items that have no partner in at least one input.      |

With orders on the first input and customers on the second, matched on `customer`:

```json
[{ "id": 1, "customer": 7, "total": 20, "name": "Ada" }]
```

Values are compared as text, so the number `7` matches the text `"7"`. An item that lacks the field, or holds `null` in it, matches nothing.

### Match by position

Joins the first item of every input, then the second, and so on. **Keep** works as it does for Match by field, so **Items found in every input** stops at the shortest list and **All items** carries on to the longest.

### All combinations

Returns one item for every combination of one item from each input. Two sizes and three colours give six items. An input with no items gives an empty list.

### Choose one input

Passes one input through without changing it.

| Pass through                     | Result                                           |
| -------------------------------- | ------------------------------------------------ |
| **The first input that arrived** | The first input, from the top, whose branch ran. |
| A named input                    | That input, or `null` when it did not arrive.    |

After an If, connect each side to an input and leave this on **The first input that arrived**. The node's output is then whichever side ran:

```text
{{ nodes.merge_1 }}
```

## Shared field names

When joined items have a field with the same name, one of them wins.

| Choice                             | Result                                                            |
| ---------------------------------- | ----------------------------------------------------------------- |
| **The later input wins**           | The value from the input further down the list is kept.           |
| **The earlier input wins**         | The value from the input further up the list is kept.             |
| **Merge nested objects**           | Objects under the same field are merged field by field.           |
| **Keep each input under its name** | Nothing is overwritten. Each item holds one field for each input. |

With **Keep each input under its name**:

```json
[{ "orders": { "id": 1, "total": 20 }, "customers": { "id": 7, "total": 0 } }]
```

An item that is not an object, such as a number, is always kept under its input's name.

## When an input does not arrive

An input does not arrive when:

- its branch was not taken, for example the other side of an If or Switch,
- the node before it failed with **On error** set to **Continue**, so it passed on an error instead of a result,
- the node before it took its **Error** output, and the input is connected to its normal output.

Connect an **Error** output to an input when you want the error itself in the merge. It then arrives as `{ "error": "..." }`.

| When an input does not arrive       | Result                                                               |
| ----------------------------------- | -------------------------------------------------------------------- |
| **Merge the inputs that arrived**   | The default. The input counts as one with no items.                  |
| **Skip this node and what follows** | The node returns `null` and the nodes connected after it do not run. |
| **Fail this node**                  | The node fails and names the inputs that did not arrive.             |

The node always waits until every connected branch has finished or been skipped before it decides. It never starts early with part of the data.

## In the run view

Selecting a Merge in a [run](/guides/workflows/runs/) lists its inputs, the node each came from, and whether it arrived, did not arrive or failed. The step's input holds the value that reached each input.

## Limits

- A Merge takes 2 to 10 inputs, with one connection each.
- A Merge inside a [Loop](/guides/nodes/logic/#loop) can take inputs from nodes inside the loop and from nodes that run before the loop. A node on a branch beside the loop may not have finished when the loop reads it, so that connection is rejected. Connect that node so it runs before the loop.
- A merge that would return more than 100,000 items fails. Narrow the inputs, or use the first match only.
- There is no SQL mode. For a combination these modes do not cover, use a [Code](/guides/nodes/code/) node, which can read every input as `nodes.<key>`.

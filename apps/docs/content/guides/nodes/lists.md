---
title: Lists
description: Merge, filter, sort, limit, group and compare lists of items.
---

The list nodes take a list and give back a new one. Use them to shape data between the node that fetches it and the node that uses it.

## How list nodes read data

Each node has an **Items** field. Put an expression in it that gives a list:

```text
{{ nodes.http_1.body.items }}
```

The node's output is the new list, so the next node reads it the same way:

```text
{{ nodes.filter_1 }}
```

A node fails when **Items** is not a list.

Some fields name a field of each item. Write the name as plain text, not as an expression. A dot reaches a nested field, and a number picks an entry of a list:

| You write        | It reads                       |
| ---------------- | ------------------------------ |
| `status`         | The `status` of each item.     |
| `customer.email` | The `email` inside `customer`. |
| `tags.0`         | The first entry of `tags`.     |

Where a field takes several names, separate them with commas.

To change each item in a way these nodes cannot, use a [Loop](/guides/nodes/logic/#loop) or a [Code](/guides/nodes/code/) node.

## Merge

Joins two lists into one.

| Field       | Notes                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------- |
| **Mode**    | **Append**, **Combine by matching field**, **Combine by position** or **Choose one input**. |
| **Input A** | An expression that gives a list.                                                            |
| **Input B** | An expression that gives a list.                                                            |

An input that is empty counts as an empty list. This lets Merge join the two branches of an If node, where only one branch ran.

| Mode                          | Output                                                                  |
| ----------------------------- | ----------------------------------------------------------------------- |
| **Append**                    | The items of A, then the items of B.                                    |
| **Combine by matching field** | One item for each pair whose fields are equal, with the fields of both. |
| **Combine by position**       | The first item of A joined with the first of B, and so on.              |
| **Choose one input**          | A, B, or the first of the two that has items.                           |

**Combine by matching field** has more settings:

| Field                             | Default                   | Notes                                                             |
| --------------------------------- | ------------------------- | ----------------------------------------------------------------- |
| **Field in A**                    |                           | The field to match on. Required.                                  |
| **Field in B**                    | Same as A                 | Fill it in when B uses another name.                              |
| **Keep**                          | **Only items that match** | Or everything from A, everything from B, or everything from both. |
| **When both have the same field** | **Use the value from B**  | Or the value from A.                                              |

Values are compared as text, so an `id` of `7` matches an `id` of `"7"`. An item whose field is missing matches nothing. When one item of A matches several items of B, the output has one item for each pair.

In **Combine by position**, **Items without a partner** decides what happens when one list is longer than the other.

## Filter

Keeps the items that match conditions.

| Field                           | Default                  | Notes                                                |
| ------------------------------- | ------------------------ | ---------------------------------------------------- |
| **Items**                       |                          | An expression that gives a list.                     |
| **Keep an item when**           | **All conditions match** | Or **Any condition matches**.                        |
| **Conditions**                  |                          | Up to 20. Each has a field, an operator and a value. |
| **Ignore upper and lower case** | **No**                   | Applies to text comparisons.                         |

A condition's value can be an expression. It is worked out once, not once per item. Leave the field of a condition empty to test the item itself, which is how you filter a list of plain values.

| Operator                                                              | Matches when                                                                                       |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **is equal to**, **is not equal to**                                  | The field and the value read the same. `5` equals `"5"`.                                           |
| **contains**, **does not contain**                                    | The text holds the value, or the list has it as an entry.                                          |
| **starts with**, **ends with**                                        | The text starts or ends with the value.                                                            |
| **is greater than**, **is less than** and the two "or equal to" forms | Compared as numbers when both are numbers, otherwise as text. ISO dates compare correctly as text. |
| **exists**, **does not exist**                                        | The field is there and is not `null`.                                                              |
| **is empty**, **is not empty**                                        | The field is missing, `null`, empty text, an empty list or an empty object.                        |

With no conditions, every item is kept.

## Sort

Puts a list in order.

| Field       | Notes                                                  |
| ----------- | ------------------------------------------------------ |
| **Items**   | An expression that gives a list.                       |
| **Sort by** | Up to 10 fields, each **Ascending** or **Descending**. |

Later fields break ties in earlier ones. With no fields, the items themselves are compared, which sorts a list of numbers or text.

Numbers sort as numbers, and so does text that holds a number, such as `"1.25"`. Other text sorts alphabetically, and a number inside text counts as a number, so `item 9` comes before `item 10`. Items without the field go last in both directions.

## Limit

Keeps the first or last items of a list.

| Field             | Default             | Notes                            |
| ----------------- | ------------------- | -------------------------------- |
| **Items**         |                     | An expression that gives a list. |
| **Maximum items** | `10`                | A whole number, 0 or more.       |
| **Keep**          | **The first items** | Or **The last items**.           |

## Aggregate

Gathers values from many items into one object.

| Field      | Default           | Notes                            |
| ---------- | ----------------- | -------------------------------- |
| **Items**  |                   | An expression that gives a list. |
| **Gather** | **Chosen fields** | Or **Whole items**.              |

With **Chosen fields**, add one row per field. Each becomes a list of that field's values. The list is named after the field unless you give it a name. Two fields that end in the same name are named by their whole path, as in `user_id` and `order_id`:

```json
{ "emails": ["ada@example.com", "bo@example.com"], "total": [40, 15] }
```

Items without the field are left out. Turn on **Keep a place for items without the field** to put `null` there instead, so every list has the same length. Turn on **When a value is a list, add its entries one by one** to flatten lists of lists.

With **Whole items**, the output holds the items under one name, `data` by default. **Only these fields** trims each item first.

## Summarize

Counts, sums or averages a list, as a whole or in groups.

| Field                          | Notes                                              |
| ------------------------------ | -------------------------------------------------- |
| **Items**                      | An expression that gives a list.                   |
| **Group by**                   | Fields to group on, separated by commas. Optional. |
| **Summaries**                  | Up to 20. Each has an operation and a field.       |
| **Separator for Join as text** | Defaults to a comma and a space.                   |

| Operation                | Result                                                                  |
| ------------------------ | ----------------------------------------------------------------------- |
| **Count**                | How many items have the field. With no field, how many items there are. |
| **Count unique**         | How many different values the field has.                                |
| **Sum**                  | The total of the numbers. Values that are not numbers are skipped.      |
| **Average**              | The mean of the numbers, or `null` when there are none.                 |
| **Minimum**, **Maximum** | The smallest or largest value.                                          |
| **Join as text**         | The values as one text, with the separator between them.                |
| **Collect as list**      | The values as a list.                                                   |

Each result is named after the operation and the field, such as `sum_total` or `countUnique_customer_country`. A count with no field is named `count`. When two names would be the same, a group field takes its whole path, as in `user_id` and `order_id`, and a repeated name gets a number, as in `sum_total_2`.

Without **Group by**, the output is one object:

```json
{ "count": 4, "sum_total": 80 }
```

With **Group by**, the output is a list with one object per group, in the order the groups first appear:

```json
[
  { "country": "GB", "count": 2, "sum_total": 65 },
  { "country": "DE", "count": 2, "sum_total": 15 }
]
```

## Split Out

Turns a list inside an item into separate items.

| Field                  | Default              | Notes                                                     |
| ---------------------- | -------------------- | --------------------------------------------------------- |
| **Items**              |                      | An expression that gives one object or a list of objects. |
| **Field to split out** |                      | The field of each item that holds a list. Required.       |
| **Include**            | **Only the entries** | Or all other fields of the item, or chosen fields.        |
| **Fields to include**  |                      | Used with **Chosen fields of the item**.                  |
| **Name for the entry** | The field's own name | The field each entry is stored under.                     |

For an order with two line items and **Include** set to all other fields, the output is:

```json
[
  { "id": 7, "lineItems": { "sku": "x" } },
  { "id": 7, "lineItems": { "sku": "y" } }
]
```

With **Only the entries**, the output is the entries alone. Items without the field are skipped.

## Remove Duplicates

Drops items that repeat another one.

| Field                            | Default            | Notes                            |
| -------------------------------- | ------------------ | -------------------------------- |
| **Items**                        |                    | An expression that gives a list. |
| **Compare**                      | **All fields**     | Or **Chosen fields**.            |
| **Fields to compare**            |                    | Used with **Chosen fields**.     |
| **Of each set of repeats, keep** | **The first item** | Or **The last item**.            |

Two items are the same when the compared fields hold the same values. The order of fields inside an item does not matter. Here the number `1` and the text `"1"` are different values.

The node only looks at the list it is given. To skip items seen in earlier runs, keep their ids in [Storage](/guides/nodes/data/#storage).

## Compare Datasets

Finds what two lists share and where they differ.

| Field                       | Notes                                                                           |
| --------------------------- | ------------------------------------------------------------------------------- |
| **Input A**                 | An expression that gives a list.                                                |
| **Input B**                 | An expression that gives a list.                                                |
| **Fields to match on**      | The fields that say two items are the same record, such as `id`.                |
| **Fields to match on in B** | Fill it in when B uses other names.                                             |
| **Fields to ignore**        | Fields that may differ without making two items different, such as `updatedAt`. |

Items are paired by the fields to match on. The node's output holds four lists:

```json
{
  "onlyInA": [{ "id": 3, "name": "Cy" }],
  "onlyInB": [{ "id": 4, "name": "Di" }],
  "same": [{ "id": 1, "name": "Ada" }],
  "different": [
    {
      "a": { "id": 2, "name": "Bo" },
      "b": { "id": 2, "name": "Bob" },
      "changed": ["name"]
    }
  ]
}
```

The node has four outputs, **Only in A**, **Only in B**, **Same** and **Different**. A run follows only the outputs whose list has items. Read the list in the nodes after it, for example `{{ nodes.compare_1.onlyInB }}`.

With no fields to match on, two items pair only when they are equal in every field, so **Different** stays empty.

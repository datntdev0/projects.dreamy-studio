ALL = "all"


def parse_bounds(token: str, expression: str) -> tuple[int, int]:
    bounds = [part.strip() for part in token.replace(":", "-").split("-")]
    if len(bounds) > 2 or not all(part.isdigit() and int(part) > 0 for part in bounds):
        raise ValueError(f"'{expression}' is not a range. Try 'all', '1,3,5' or '23-34'.")
    return int(bounds[0]), int(bounds[-1])


def parse_range(expression: str, available: set[int]) -> set[int]:
    expression = (expression or ALL).strip()
    if expression == ALL:
        return set(available)
    wanted: set[int] = set()
    for token in expression.strip("[]()").split(","):
        first, last = parse_bounds(token, expression)
        wanted.update(range(first, last + 1))
    return wanted

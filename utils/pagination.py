from dataclasses import dataclass
#Query optimization

DEFAULT_PER_PAGE = 20
MAX_PER_PAGE = 50


@dataclass(frozen=True)
class Pagination:
    page: int
    per_page: int

    @property
    def skip(self):
        return (self.page - 1) * self.per_page

    @property
    def limit(self):
        return self.per_page


def parse_pagination(args):
    page = _positive_int(args.get('page', 1), 'page', minimum=1)
    per_page = _positive_int(args.get('per_page', DEFAULT_PER_PAGE), 'per_page', minimum=1)
    return Pagination(page=page, per_page=min(per_page, MAX_PER_PAGE))


def pagination_meta(pagination, total):
    pages = (total + pagination.per_page - 1) // pagination.per_page
    return {
        'page': pagination.page,
        'per_page': pagination.per_page,
        'total': total,
        'pages': pages,
    }


def _positive_int(value, field_name, minimum):
    if isinstance(value, bool):
        raise ValueError(f'{field_name} must be an integer')
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f'{field_name} must be an integer') from exc
    if parsed < minimum:
        raise ValueError(f'{field_name} must be at least {minimum}')
    return parsed

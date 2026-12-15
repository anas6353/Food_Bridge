from bson import ObjectId


def to_object_id(value, field_name='id') -> ObjectId:
    if not isinstance(value, str) or not ObjectId.is_valid(value):
        raise ValueError(f'{field_name} must be a valid ObjectId')
    return ObjectId(value)


def object_id_str(value) -> str:
    return str(value)

import pytest


def _list_ids(response):
    data = response.data
    if isinstance(data, dict) and "results" in data:
        return [row["id"] for row in data["results"]]
    return [row["id"] for row in data]


@pytest.mark.django_db
def test_unauthenticated_garage_access_rejected(api_client):
    bikes = api_client.get("/api/v1/bikes/")
    cars = api_client.get("/api/v1/cars/")
    assert bikes.status_code == 401
    assert cars.status_code == 401


@pytest.mark.django_db
def test_bike_crud_for_owner(api_client, customer):
    api_client.force_authenticate(customer)
    created = api_client.post(
        "/api/v1/bikes/",
        {
            "brand": "Honda",
            "model": "Activa",
            "year": 2022,
            "registration_number": "TN09AB1234",
            "is_primary": True,
        },
        format="json",
    )
    assert created.status_code == 201
    bike_id = created.data["id"]

    listed = api_client.get("/api/v1/bikes/")
    assert listed.status_code == 200
    assert bike_id in _list_ids(listed)

    updated = api_client.patch(
        f"/api/v1/bikes/{bike_id}/",
        {"color": "Blue"},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.data["color"] == "Blue"

    deleted = api_client.delete(f"/api/v1/bikes/{bike_id}/")
    assert deleted.status_code in (204, 200)
    listed_after = api_client.get("/api/v1/bikes/")
    assert bike_id not in _list_ids(listed_after)


@pytest.mark.django_db
def test_other_customer_cannot_edit_or_delete_bike(api_client, bike, other_customer):
    api_client.force_authenticate(other_customer)
    patched = api_client.patch(
        f"/api/v1/bikes/{bike.id}/",
        {"color": "Red"},
        format="json",
    )
    deleted = api_client.delete(f"/api/v1/bikes/{bike.id}/")
    assert patched.status_code == 404
    assert deleted.status_code == 404
    bike.refresh_from_db()
    assert bike.color != "Red"
    assert bike.is_deleted is False


@pytest.mark.django_db
def test_car_crud_for_owner(api_client, customer):
    api_client.force_authenticate(customer)
    created = api_client.post(
        "/api/v1/cars/",
        {
            "brand": "Hyundai",
            "model": "i20",
            "year": 2021,
            "registration_number": "TN09CD5678",
            "segment": "hatchback",
            "is_primary": True,
        },
        format="json",
    )
    assert created.status_code == 201
    car_id = created.data["id"]

    listed = api_client.get("/api/v1/cars/")
    assert listed.status_code == 200
    assert car_id in _list_ids(listed)

    updated = api_client.patch(
        f"/api/v1/cars/{car_id}/",
        {"color": "White"},
        format="json",
    )
    assert updated.status_code == 200
    assert updated.data["color"] == "White"

    deleted = api_client.delete(f"/api/v1/cars/{car_id}/")
    assert deleted.status_code in (204, 200)
    listed_after = api_client.get("/api/v1/cars/")
    assert car_id not in _list_ids(listed_after)


@pytest.mark.django_db
def test_other_customer_cannot_edit_or_delete_car(api_client, car, other_customer):
    api_client.force_authenticate(other_customer)
    patched = api_client.patch(
        f"/api/v1/cars/{car.id}/",
        {"color": "Black"},
        format="json",
    )
    deleted = api_client.delete(f"/api/v1/cars/{car.id}/")
    assert patched.status_code == 404
    assert deleted.status_code == 404
    car.refresh_from_db()
    assert car.is_deleted is False

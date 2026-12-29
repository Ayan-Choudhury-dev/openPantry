/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // Household members: any authenticated member on this single-household server
  // can see and manage the member list; anonymous signup is closed.
  collection.listRule = '@request.auth.id != ""'
  collection.viewRule = '@request.auth.id != ""'
  collection.createRule = '@request.auth.id != ""'
  collection.updateRule = '@request.auth.id != ""'
  collection.deleteRule = '@request.auth.id != ""'

  // add field
  collection.fields.addAt(10, new Field({
    "autogeneratePattern": "",
    "hidden": false,
    "id": "text1864495378",
    "max": 12,
    "min": 0,
    "name": "invite_code",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  // add field
  collection.fields.addAt(11, new Field({
    "hidden": false,
    "id": "date2238440568",
    "max": "",
    "min": "",
    "name": "invite_expires",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "date"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  collection.listRule = 'id = @request.auth.id'
  collection.viewRule = 'id = @request.auth.id'
  collection.createRule = ''
  collection.updateRule = 'id = @request.auth.id'
  collection.deleteRule = 'id = @request.auth.id'

  // remove field
  collection.fields.removeById("text1864495378")

  // remove field
  collection.fields.removeById("date2238440568")

  return app.save(collection)
})

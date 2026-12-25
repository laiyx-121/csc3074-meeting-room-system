import React, { useState, useEffect } from 'react'
import { Plus, Pencil, Archive, RotateCcw, CloudUpload } from 'lucide-react'
import { api, useData, Modal, Photo, RoomInfo, facilities, ErrorLine } from './shared'
import { SearchBar } from './rooms'

export function Admin({ notify }) {
  const [version, reload] = useState(0)
  const { data, error } = useData('/rooms?all=1', version)
  const [editing, edit] = useState(null)
  const [chosen, pick] = useState(null)
  const [pending, wait] = useState(false)
  const [message, fail] = useState('')
  const [archived, showArchived] = useState(false)
  const [query, setQuery] = useState('')
  const list = data?.filter(
    (r) =>
      r.active !== archived &&
      (r.name + ' ' + r.location).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const refresh = () => reload((v) => v + 1)
  async function toggle() {
    wait(true)
    try {
      await api('/rooms/' + chosen.id, 'PATCH', { active: !chosen.active })
      notify(chosen.active ? 'Room archived' : 'Room restored')
      pick(null)
      refresh()
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Manage rooms</h1>
          <p>Update room details, amenities and photos.</p>
        </div>
        <button className="primary" onClick={() => edit({})}>
          <Plus size={18} />
          Add room
        </button>
      </div>
      <div className="tabs">
        <button aria-pressed={!archived} onClick={() => showArchived(false)}>
          Active
        </button>
        <button aria-pressed={archived} onClick={() => showArchived(true)}>
          Archived
        </button>
        <SearchBar query={query} setQuery={setQuery} />
      </div>
      <ErrorLine error={error} />
      {!data && !error && <div className="empty">Loading rooms…</div>}
      {list?.length === 0 && <div className="empty">No matching rooms.</div>}
      <div className="rows">
        {list?.map((r) => (
          <article className="row" key={r.id}>
            <div className="thumb">
              <Photo room={r} />
            </div>
            <div className="row-details">
              <h3>{r.name}</h3>
              <RoomInfo room={r} />
            </div>
            <div className="row-buttons">
              <button className="outline" onClick={() => edit(r)}>
                <Pencil size={15} />
                Edit
              </button>
              <button
                className="outline"
                onClick={() => {
                  fail('')
                  pick(r)
                }}
              >
                {r.active ? (
                  <>
                    <Archive size={15} />
                    Archive
                  </>
                ) : (
                  <>
                    <RotateCcw size={15} />
                    Restore
                  </>
                )}
              </button>
            </div>
          </article>
        ))}
      </div>
      {editing && (
        <Editor
          room={editing}
          close={() => {
            edit(null)
            refresh()
          }}
          done={() => {
            if (!editing.id) {
              showArchived(false)
              setQuery('')
            }
            notify(editing.id ? 'Changes saved' : 'Room added')
            edit(null)
            refresh()
          }}
        />
      )}
      {chosen && (
        <Modal small close={() => pick(null)} busy={pending}>
          <div className="modal-pad">
            <h2 id="dialog-title">
              {chosen.active ? 'Archive' : 'Restore'} {chosen.name}?
            </h2>
            <p>
              {chosen.active
                ? 'Employees will no longer see this room. Past bookings will be preserved.'
                : 'Employees can find and book this room again.'}
            </p>
            <ErrorLine error={message} />
            <div className="actions">
              <button disabled={pending} className="outline" onClick={() => pick(null)}>
                Cancel
              </button>
              <button disabled={pending} className="primary" onClick={toggle}>
                {chosen.active ? 'Archive room' : 'Restore room'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

function Editor({ room, done, close }) {
  const [id, record] = useState(room.id)
  const [photo, upload] = useState(null)
  const [preview, setPreview] = useState(room.image)
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  useEffect(() => {
    if (!photo) {
      setPreview(room.image)
      return
    }
    const url = URL.createObjectURL(photo)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photo, room.image])
  async function save(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const values = {
      name: form.get('name'),
      location: form.get('location'),
      capacity: Number(form.get('capacity')),
      amenities: form.getAll('amenities'),
    }
    wait(true)
    fail('')
    let saved = false
    try {
      const result = await api(id ? '/rooms/' + id : '/rooms', id ? 'PUT' : 'POST', values)
      record(result.id)
      saved = true
      if (photo) await api('/rooms/' + result.id + '/image', 'PUT', photo)
      done()
    } catch (e) {
      fail((saved ? 'Room details saved. Photo failed. ' : '') + e.message)
      wait(false)
    }
  }
  return (
    <Modal close={close} busy={pending}>
      <form className="modal-pad" onSubmit={save}>
        <h2 id="dialog-title">{id ? 'Edit room' : 'Add room'}</h2>
        <label className="upload">
          {preview ? (
            <div className="thumb">
              <img className="room-image" alt="Photo preview" src={preview} />
            </div>
          ) : (
            <CloudUpload size={28} />
          )}
          <span>
            <strong>{preview ? 'Change photo' : 'Upload photo'}</strong>
            <small>JPEG, PNG or WebP · Up to 5 MB</small>
          </span>
          <input
            type="file"
            aria-label="Room photo"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files[0]
              if (!f) return
              if (f.size > 5242880 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
                upload(null)
                fail('Select a JPEG, PNG or WebP up to 5 MB.')
                e.target.value = ''
                return
              }
              fail('')
              upload(f)
            }}
          />
        </label>
        <label className="input">
          Room name
          <input
            name="name"
            required
            pattern=".*\S.*"
            maxLength={80}
            defaultValue={room.name}
            placeholder="e.g. Willow"
          />
        </label>
        <div className="two">
          <label className="input">
            Location
            <input
              name="location"
              required
              pattern=".*\S.*"
              maxLength={100}
              defaultValue={room.location}
              placeholder="Level 2 · East wing"
            />
          </label>
          <label className="input">
            Seats
            <input
              name="capacity"
              required
              type="number"
              min="1"
              max="500"
              defaultValue={room.capacity || 6}
            />
          </label>
        </div>
        <fieldset>
          <legend>Amenities</legend>
          {Object.entries(facilities).map(([key, Icon]) => (
            <label key={key}>
              <input
                type="checkbox"
                name="amenities"
                defaultChecked={room.amenities?.includes(key)}
                value={key}
              />
              <Icon size={16} />
              {key}
            </label>
          ))}
        </fieldset>
        <ErrorLine error={error} />
        <div className="actions">
          <button className="outline" type="button" disabled={pending} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={pending}>
            {pending ? 'Saving…' : id ? 'Save changes' : 'Create room'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
